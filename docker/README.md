# Epson Serial Print Server

Docker container that bridges HTTP requests to a serial-connected Epson printer.

## Quick Start

```bash
# Build and run
docker-compose up -d

# Check status (shows auto-detected device)
curl http://localhost/status
```

## Auto-Detection

By default, the container **automatically detects** USB serial devices:

1. Scans `/dev/ttyUSB*` and `/dev/ttyACM*`
2. Prefers devices with Epson vendor ID (`04b8`)
3. Falls back to first available device
4. Uses `SERIAL_PORT` as last resort

**To disable auto-detection:**
```yaml
environment:
  - AUTO_DETECT=false
  - SERIAL_PORT=/dev/ttyUSB0
```

## Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `AUTO_DETECT` | `true` | Auto-detect USB serial device |
| `SERIAL_PORT` | `/dev/ttyUSB0` | Fallback serial device |
| `SERIAL_BAUD` | `9600` | Baud rate |
| `SERIAL_TIMEOUT` | `5` | Timeout in seconds |

## Odoo Configuration

In Odoo POS Settings:
- **IP**: Docker host IP (e.g., `192.168.1.100`)
- **Port**: `80`

## Troubleshooting

**Check detected device:**
```bash
curl http://localhost/status
# Returns: "OK - Serial port /dev/ttyUSB0 (auto-detected) available"
```

**Container logs:**
```bash
docker logs epson-serial-printer
```

**List USB devices on host:**
```bash
ls -la /dev/ttyUSB* /dev/ttyACM* 2>/dev/null
```

