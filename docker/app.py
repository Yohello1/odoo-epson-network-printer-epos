#!/usr/bin/env python3
"""
Epson Serial Print Server

A simple HTTP server that receives ePOS-Print XML or raw ESC/POS commands
and forwards them to a serial-connected Epson printer.

Environment Variables:
    SERIAL_PORT: Serial port device (default: auto-detect, fallback /dev/ttyUSB0)
    SERIAL_BAUD: Baud rate (default: 9600)
    SERIAL_TIMEOUT: Timeout in seconds (default: 5)
    HTTP_PORT: HTTP server port (default: 80)
    AUTO_DETECT: Enable auto-detection of serial port (default: true)
"""

import os
import re
import glob
import logging
from flask import Flask, request, Response
import serial

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = Flask(__name__)

# Serial port configuration from environment
SERIAL_PORT_MANUAL = os.getenv('SERIAL_PORT', '/dev/ttyUSB0')
SERIAL_BAUD = int(os.getenv('SERIAL_BAUD', '9600'))
SERIAL_TIMEOUT = int(os.getenv('SERIAL_TIMEOUT', '5'))
AUTO_DETECT = os.getenv('AUTO_DETECT', 'true').lower() in ('true', '1', 'yes')

# Known Epson USB vendor IDs
EPSON_VENDOR_IDS = ['04b8']  # Epson's USB vendor ID


def auto_detect_serial_port():
    """
    Auto-detect USB serial ports, preferring Epson printers.
    Returns the best candidate port or None.
    """
    candidates = []
    
    # Scan for USB serial devices
    patterns = ['/dev/ttyUSB*', '/dev/ttyACM*', '/dev/serial/by-id/*']
    for pattern in patterns:
        candidates.extend(glob.glob(pattern))
    
    if not candidates:
        logger.warning("No USB serial devices found")
        return None
    
    logger.info(f"Found serial devices: {candidates}")
    
    # Try to identify Epson printers via sysfs (if available)
    for device in candidates:
        try:
            # For /dev/ttyUSB0, check /sys/class/tty/ttyUSB0/device/
            if '/dev/tty' in device:
                tty_name = os.path.basename(device)
                vendor_path = f"/sys/class/tty/{tty_name}/device/../idVendor"
                if os.path.exists(vendor_path):
                    with open(vendor_path) as f:
                        vendor_id = f.read().strip().lower()
                    if vendor_id in EPSON_VENDOR_IDS:
                        logger.info(f"Found Epson device: {device} (vendor: {vendor_id})")
                        return device
        except Exception as e:
            logger.debug(f"Could not check vendor for {device}: {e}")
    
    # If no Epson found, return first available
    logger.info(f"Using first available device: {candidates[0]}")
    return candidates[0]


def get_serial_port():
    """Get the serial port to use, with auto-detection if enabled."""
    if AUTO_DETECT:
        detected = auto_detect_serial_port()
        if detected:
            return detected
        logger.warning(f"Auto-detect failed, falling back to {SERIAL_PORT_MANUAL}")
    return SERIAL_PORT_MANUAL


def get_serial_connection():
    """Create a serial connection to the printer."""
    port = get_serial_port()
    try:
        ser = serial.Serial(
            port=port,
            baudrate=SERIAL_BAUD,
            bytesize=serial.EIGHTBITS,
            parity=serial.PARITY_NONE,
            stopbits=serial.STOPBITS_ONE,
            timeout=SERIAL_TIMEOUT
        )
        logger.info(f"Connected to serial port: {port}")
        return ser
    except serial.SerialException as e:
        logger.error(f"Failed to open serial port {port}: {e}")
        return None


def extract_text_from_epos_xml(xml_data):
    """
    Extract text content from ePOS-Print XML.
    Simple regex-based extraction for <text> elements.
    """
    text_content = ""
    
    # Find all <text>...</text> elements
    text_matches = re.findall(r'<text[^>]*>([^<]*)</text>', xml_data)
    for match in text_matches:
        # Decode XML entities
        text = match.replace('&#10;', '\n')
        text = text.replace('&amp;', '&')
        text = text.replace('&lt;', '<')
        text = text.replace('&gt;', '>')
        text = text.replace('&quot;', '"')
        text = text.replace('&apos;', "'")
        text_content += text
    
    return text_content


def generate_escpos_from_text(text):
    """
    Generate basic ESC/POS commands from text.
    """
    buffer = bytearray()
    
    # Initialize printer
    buffer.extend([0x1B, 0x40])  # ESC @ - Initialize
    
    # Add text
    buffer.extend(text.encode('utf-8', errors='replace'))
    
    # Feed and cut
    buffer.extend([0x0A, 0x0A, 0x0A])  # Line feeds
    buffer.extend([0x1D, 0x56, 0x42, 0x00])  # GS V B 0 - Full cut
    
    return bytes(buffer)


def send_to_printer(data):
    """Send raw bytes to the serial printer."""
    ser = get_serial_connection()
    if not ser:
        return False, "Failed to connect to printer"
    
    try:
        ser.write(data)
        ser.flush()
        ser.close()
        logger.info(f"Sent {len(data)} bytes to printer")
        return True, "Success"
    except Exception as e:
        logger.error(f"Error sending to printer: {e}")
        ser.close()
        return False, str(e)


@app.route('/cgi-bin/epos/service.cgi', methods=['POST'])
def epos_service():
    """
    Handle ePOS-Print XML requests.
    This endpoint is compatible with Epson's ePOS-Print API.
    """
    logger.info("Received ePOS-Print request")
    
    try:
        xml_data = request.data.decode('utf-8')
        logger.debug(f"XML data: {xml_data[:500]}")
        
        # Extract text from XML
        text = extract_text_from_epos_xml(xml_data)
        if not text:
            logger.warning("No text content found in XML")
            text = "Empty print job\n"
        
        # Generate ESC/POS and send
        escpos_data = generate_escpos_from_text(text)
        success, message = send_to_printer(escpos_data)
        
        # Return ePOS-compatible response
        if success:
            response_xml = '''<?xml version="1.0" encoding="utf-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">
  <soapenv:Body>
    <response success="true" code="" status="0"/>
  </soapenv:Body>
</soapenv:Envelope>'''
        else:
            response_xml = f'''<?xml version="1.0" encoding="utf-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">
  <soapenv:Body>
    <response success="false" code="EX_TIMEOUT" status="1">{message}</response>
  </soapenv:Body>
</soapenv:Envelope>'''
        
        return Response(response_xml, mimetype='text/xml')
        
    except Exception as e:
        logger.error(f"Error processing ePOS request: {e}")
        return Response(f"Error: {e}", status=500)


@app.route('/print', methods=['POST'])
def raw_print():
    """
    Handle raw ESC/POS byte data.
    Accepts raw bytes or JSON with a 'data' array of byte values.
    """
    logger.info("Received raw print request")
    
    try:
        content_type = request.content_type or ''
        
        if 'application/json' in content_type:
            # JSON with byte array
            json_data = request.get_json()
            if 'data' in json_data:
                data = bytes(json_data['data'])
            else:
                return Response("Missing 'data' field", status=400)
        else:
            # Raw bytes
            data = request.data
        
        success, message = send_to_printer(data)
        
        if success:
            return Response("OK", status=200)
        else:
            return Response(f"Error: {message}", status=500)
            
    except Exception as e:
        logger.error(f"Error processing raw print: {e}")
        return Response(f"Error: {e}", status=500)


@app.route('/status', methods=['GET'])
@app.route('/', methods=['GET'])
def status():
    """Health check endpoint."""
    port = get_serial_port()
    ser = get_serial_connection()
    if ser:
        ser.close()
        auto_msg = " (auto-detected)" if AUTO_DETECT else ""
        return Response(f"OK - Serial port {port}{auto_msg} available", status=200)
    else:
        return Response(f"ERROR - Cannot open {port}", status=503)


if __name__ == '__main__':
    http_port = int(os.getenv('HTTP_PORT', '80'))
    serial_port = get_serial_port()
    logger.info(f"Starting Epson Serial Print Server on port {http_port}")
    logger.info(f"Serial port: {serial_port} at {SERIAL_BAUD} baud")
    logger.info(f"Auto-detect: {'enabled' if AUTO_DETECT else 'disabled'}")
    app.run(host='0.0.0.0', port=http_port)
