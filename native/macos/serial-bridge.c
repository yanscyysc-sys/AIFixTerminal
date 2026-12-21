#include <CoreFoundation/CoreFoundation.h>
#include <IOKit/IOKitLib.h>
#include <IOKit/serial/IOSerialKeys.h>
#include <IOKit/serial/ioss.h>
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <termios.h>
#include <unistd.h>

static volatile sig_atomic_t g_running = 1;

static void handle_signal(int sig) {
    (void)sig;
    g_running = 0;
}

static bool get_cf_string_prop(io_registry_entry_t entry, CFStringRef key, char *buf, size_t buf_size) {
    CFTypeRef ref = IORegistryEntryCreateCFProperty(entry, key, kCFAllocatorDefault, 0);
    if (!ref) return false;
    bool ok = false;
    if (CFGetTypeID(ref) == CFStringGetTypeID()) {
        ok = CFStringGetCString((CFStringRef)ref, buf, (CFIndex)buf_size, kCFStringEncodingUTF8);
    }
    CFRelease(ref);
    return ok && buf[0] != '\0';
}

static void trim_whitespace(char *s) {
    size_t len = strlen(s);
    while (len > 0 && (s[len - 1] == ' ' || s[len - 1] == '\t' || s[len - 1] == '\r' || s[len - 1] == '\n')) {
        s[--len] = '\0';
    }
    char *start = s;
    while (*start == ' ' || *start == '\t') start++;
    if (start != s) memmove(s, start, strlen(start) + 1);
}

static void sanitize_output(char *s) {
    for (char *p = s; *p; p++) {
        if (*p == '\r' || *p == '\n') *p = ' ';
    }
    trim_whitespace(s);
}

static void find_usb_names_safe(io_registry_entry_t start_entry, char *vendor, size_t vlen, char *product, size_t plen) {
    vendor[0] = '\0';
    product[0] = '\0';

    io_registry_entry_t curr = start_entry;
    IOObjectRetain(curr);

    for (int depth = 0; depth < 14 && (vendor[0] == '\0' || product[0] == '\0'); depth++) {
        if (product[0] == '\0') {
            if (!get_cf_string_prop(curr, CFSTR("USB Product Name"), product, plen)) {
                if (!get_cf_string_prop(curr, CFSTR("kUSBProductString"), product, plen)) {
                    get_cf_string_prop(curr, CFSTR("Product Name"), product, plen);
                }
            }
        }
        if (vendor[0] == '\0') {
            if (!get_cf_string_prop(curr, CFSTR("USB Vendor Name"), vendor, vlen)) {
                if (!get_cf_string_prop(curr, CFSTR("kUSBVendorString"), vendor, vlen)) {
                    get_cf_string_prop(curr, CFSTR("Vendor Name"), vendor, vlen);
                }
            }
        }

        io_registry_entry_t parent = 0;
        kern_return_t kr = IORegistryEntryGetParentEntry(curr, kIOServicePlane, &parent);
        IOObjectRelease(curr);
        curr = 0;
        if (kr != KERN_SUCCESS || !parent) break;
        curr = parent;
    }

    if (curr) IOObjectRelease(curr);
    sanitize_output(vendor);
    sanitize_output(product);
}

static int cmd_list(void) {
    CFMutableDictionaryRef matching = IOServiceMatching(kIOSerialBSDServiceValue);
    if (!matching) return 1;

    io_iterator_t iter = 0;
    kern_return_t kr = IOServiceGetMatchingServices(0, matching, &iter);
    if (kr != KERN_SUCCESS) return 1;

    io_object_t service = 0;
    while ((service = IOIteratorNext(iter)) != 0) {
        char callout[512] = {0};
        char tty_dev[256] = {0};
        if (get_cf_string_prop(service, CFSTR(kIOCalloutDeviceKey), callout, sizeof(callout))) {
            get_cf_string_prop(service, CFSTR(kIOTTYDeviceKey), tty_dev, sizeof(tty_dev));
            sanitize_output(callout);
            sanitize_output(tty_dev);

            char vendor[256] = {0};
            char product[256] = {0};
            find_usb_names_safe(service, vendor, sizeof(vendor), product, sizeof(product));

            char friendly[768] = {0};
            if (product[0] != '\0') {
                if (vendor[0] != '\0' && strcasestr(product, vendor) == NULL) {
                    snprintf(friendly, sizeof(friendly), "%s %s (%s)", vendor, product, callout);
                } else {
                    snprintf(friendly, sizeof(friendly), "%s (%s)", product, callout);
                }
            } else if (tty_dev[0] != '\0') {
                snprintf(friendly, sizeof(friendly), "%s (%s)", tty_dev, callout);
            } else {
                snprintf(friendly, sizeof(friendly), "%s", callout);
            }

            printf("%s|||%s\n", callout, friendly);
        }
        IOObjectRelease(service);
    }

    IOObjectRelease(iter);
    fflush(stdout);
    return 0;
}

static bool write_all(int fd, const uint8_t *buf, size_t len) {
    size_t sent = 0;
    while (sent < len && g_running) {
        ssize_t n = write(fd, buf + sent, len - sent);
        if (n > 0) {
            sent += (size_t)n;
            continue;
        }
        if (n < 0 && (errno == EINTR)) continue;
        if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) {
            struct pollfd pfd;
            pfd.fd = fd;
            pfd.events = POLLOUT;
            int r = poll(&pfd, 1, 200);
            if (r < 0 && errno != EINTR) return false;
            if (r > 0 && (pfd.revents & (POLLERR | POLLHUP | POLLNVAL))) return false;
            continue;
        }
        return false;
    }
    return sent == len;
}

static int cmd_open(int argc, char **argv) {
    if (argc < 8) {
        fprintf(stderr, "__SERIAL_ERR__:参数不足\n");
        fflush(stderr);
        return 1;
    }

    const char *device = argv[2];
    long baud = strtol(argv[3], NULL, 10);
    int data_bits = (int)strtol(argv[4], NULL, 10);
    const char *parity = argv[5];
    const char *stop_bits = argv[6];
    const char *flow = argv[7];

    if (baud < 300 || baud > 12000000) baud = 115200;

    signal(SIGINT, handle_signal);
    signal(SIGTERM, handle_signal);
    signal(SIGPIPE, SIG_IGN);

    int fd = open(device, O_RDWR | O_NOCTTY | O_NONBLOCK);
    if (fd < 0) {
        if (errno == EBUSY) {
            fprintf(stderr, "__SERIAL_ERR__:串口 %s 已被其他程序占用\n", device);
        } else if (errno == EACCES) {
            fprintf(stderr, "__SERIAL_ERR__:没有权限访问串口 %s\n", device);
        } else if (errno == ENOENT) {
            fprintf(stderr, "__SERIAL_ERR__:未找到串口设备 %s\n", device);
        } else {
            fprintf(stderr, "__SERIAL_ERR__:无法打开串口 %s: %s\n", device, strerror(errno));
        }
        fflush(stderr);
        return 1;
    }

    if (ioctl(fd, TIOCEXCL) < 0) {
        // Non-fatal on some virtual drivers, ignore unless busy
    }

    struct termios tio;
    memset(&tio, 0, sizeof(tio));
    if (tcgetattr(fd, &tio) < 0) {
        fprintf(stderr, "__SERIAL_ERR__:读取串口属性失败: %s\n", strerror(errno));
        fflush(stderr);
        close(fd);
        return 1;
    }

    cfmakeraw(&tio);
    tio.c_cflag |= (CLOCAL | CREAD);

    // Data bits
    tio.c_cflag &= ~CSIZE;
    switch (data_bits) {
        case 5: tio.c_cflag |= CS5; break;
        case 6: tio.c_cflag |= CS6; break;
        case 7: tio.c_cflag |= CS7; break;
        default: tio.c_cflag |= CS8; break;
    }

    // Stop bits (macOS termios supports 1 or 2 stop bits)
    if (strcmp(stop_bits, "2") == 0) {
        tio.c_cflag |= CSTOPB;
    } else {
        tio.c_cflag &= ~CSTOPB;
    }

    // Parity
    tio.c_cflag &= ~(PARENB | PARODD);
    if (strcmp(parity, "odd") == 0) {
        tio.c_cflag |= (PARENB | PARODD);
    } else if (strcmp(parity, "even") == 0) {
        tio.c_cflag |= PARENB;
    }

    // Flow control
    tio.c_cflag &= ~CRTSCTS;
    tio.c_iflag &= ~(IXON | IXOFF | IXANY);
    if (strcmp(flow, "rtscts") == 0) {
        tio.c_cflag |= CRTSCTS;
    } else if (strcmp(flow, "xonxoff") == 0) {
        tio.c_iflag |= (IXON | IXOFF);
    } else if (strcmp(flow, "both") == 0) {
        tio.c_cflag |= CRTSCTS;
        tio.c_iflag |= (IXON | IXOFF);
    }

    tio.c_cc[VMIN] = 1;
    tio.c_cc[VTIME] = 0;

    // Set a baseline standard speed first so tcsetattr succeeds
    cfsetspeed(&tio, B115200);
    if (tcsetattr(fd, TCSANOW, &tio) < 0) {
        fprintf(stderr, "__SERIAL_ERR__:应用串口参数失败: %s\n", strerror(errno));
        fflush(stderr);
        close(fd);
        return 1;
    }

    // Apply arbitrary baud rate via macOS IOSSIOSPEED (supports 1500000, 921600, etc.)
    speed_t speed = (speed_t)baud;
    if (ioctl(fd, IOSSIOSPEED, &speed) < 0) {
        fprintf(stderr, "__SERIAL_ERR__:设置波特率 %ld bps 失败: %s\n", baud, strerror(errno));
        fflush(stderr);
        close(fd);
        return 1;
    }

    // Reduce receive latency to 1ms for responsive interactive terminal
    unsigned long latency_us = 1000;
    (void)ioctl(fd, IOSSDATALAT, &latency_us);

    // Assert DTR (and RTS when hardware flow control is not enabled)
    int modem_bits = 0;
    if (ioctl(fd, TIOCMGET, &modem_bits) == 0) {
        modem_bits |= TIOCM_DTR;
        if (strcmp(flow, "rtscts") != 0 && strcmp(flow, "both") != 0) {
            modem_bits |= TIOCM_RTS;
        }
        (void)ioctl(fd, TIOCMSET, &modem_bits);
    }

    tcflush(fd, TCIOFLUSH);

    // Set stdin non-blocking for safe polling
    int stdin_flags = fcntl(STDIN_FILENO, F_GETFL, 0);
    if (stdin_flags >= 0) {
        fcntl(STDIN_FILENO, F_SETFL, stdin_flags | O_NONBLOCK);
    }

    fprintf(stderr, "__SERIAL_READY__\n");
    fflush(stderr);

    uint8_t buf[4096];
    struct pollfd fds[2];
    fds[0].fd = fd;
    fds[0].events = POLLIN;
    fds[1].fd = STDIN_FILENO;
    fds[1].events = POLLIN;

    while (g_running) {
        fds[0].revents = 0;
        fds[1].revents = 0;

        int ret = poll(fds, 2, 250);
        if (ret < 0) {
            if (errno == EINTR) continue;
            break;
        }
        if (ret == 0) continue;

        if (fds[0].revents & POLLIN) {
            ssize_t n = read(fd, buf, sizeof(buf));
            if (n > 0) {
                if (!write_all(STDOUT_FILENO, buf, (size_t)n)) break;
            } else if (n == 0) {
                break;
            } else if (errno != EAGAIN && errno != EWOULDBLOCK && errno != EINTR) {
                break;
            }
        }
        if (fds[0].revents & (POLLERR | POLLHUP | POLLNVAL)) {
            break;
        }

        if (fds[1].revents & POLLIN) {
            ssize_t n = read(STDIN_FILENO, buf, sizeof(buf));
            if (n > 0) {
                if (!write_all(fd, buf, (size_t)n)) break;
            } else if (n == 0) {
                break;
            } else if (errno != EAGAIN && errno != EWOULDBLOCK && errno != EINTR) {
                break;
            }
        }
        if (fds[1].revents & (POLLERR | POLLHUP | POLLNVAL)) {
            break;
        }
    }

    (void)ioctl(fd, TIOCNXCL);
    close(fd);
    return 0;
}

int main(int argc, char **argv) {
    if (argc >= 2 && strcmp(argv[1], "--list") == 0) {
        return cmd_list();
    }
    if (argc >= 2 && strcmp(argv[1], "--open") == 0) {
        return cmd_open(argc, argv);
    }
    fprintf(stderr, "Usage: %s --list | --open <device> <baud> <dataBits> <parity> <stopBits> <flow>\n", argv[0]);
    return 2;
}
