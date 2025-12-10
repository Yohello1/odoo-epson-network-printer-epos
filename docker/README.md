# Epson Serial Print Server

Docker container that bridges HTTP requests to a serial-connected Epson printer.

## Quick Start

```bash
# Build and run
docker-compose up -d

# Test
curl -X GET http://localhost/status
```

## Configuration

Edit `docker-compose.yml` to configure:

| Variable | Default | Description |
|----------|---------|-------------|
| `SERIAL_PORT` | `/dev/ttyUSB0` | Serial device path |
| `SERIAL_BAUD` | `9600` | Baud rate |
| `SERIAL_TIMEOUT` | `5` | Timeout in seconds |

## Device Mapping

Make sure your serial device is mapped in `docker-compose.yml`:

```yaml
devices:
  - /dev/ttyUSB0:/dev/ttyUSB0
```

Common device paths:
- USB-Serial: `/dev/ttyUSB0`, `/dev/ttyUSB1`
- Built-in serial: `/dev/ttyS0`, `/dev/ttyS1`

## Odoo Configuration

In Odoo POS Settings, configure the printer:
- **IP**: Docker host IP (e.g., `192.168.1.100`)
- **Port**: `80` (default, matches container)

## Testing

```bash
# Print test page
curl -X POST http://localhost:9100/print \
  -H "Content-Type: application/json" \
  -d '{"data": [27,64,72,101,108,108,111,10,29,86,66,0]}'
```

## Troubleshooting

**Permission Denied on Serial Port:**
```bash
# Add user to dialout group
sudo usermod -a -G dialout $USER

# Or run container as privileged
# Uncomment 'privileged: true' in docker-compose.yml
```

**Find Serial Port:**
```bash
ls -la /dev/ttyUSB*
dmesg | grep tty
```
