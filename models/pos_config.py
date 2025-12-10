import socket
import logging
import requests
import base64
import io
from odoo import fields, models, api, _
from odoo.exceptions import UserError

_logger = logging.getLogger(__name__)


class PosConfig(models.Model):
    _inherit = 'pos.config'

    # POS Receipt Printer
    epson_printer_chk = fields.Boolean(
        string='Epson POS Printer',
        help="Enable printing receipts to a network connected Epson printer at the POS."
    )
    epson_printer_ip = fields.Char(
        string='POS Printer IP Address',
        help="IP address or hostname of the Epson printer at the Point of Sale."
    )
    epson_printer_port = fields.Integer(
        string='POS Printer Port',
        default=80,
        help="HTTP port of the Epson printer (default 80 for ePOS)."
    )
    epson_device_id = fields.Char(
        string='POS Device ID',
        default='local_printer',
        help="Device ID for ePOS-Print (usually 'local_printer')."
    )

    # Receipt Logo
    epson_receipt_logo = fields.Binary(
        string='Receipt Logo',
        help="Logo image to print at the top of receipts. Best results with monochrome BMP/PNG, max 576px wide."
    )

    # Kitchen Printer
    epson_kitchen_printer_chk = fields.Boolean(
        string='Epson Kitchen Printer',
        help="Enable printing preparation orders to a network connected Epson printer in the kitchen."
    )
    epson_kitchen_printer_ip = fields.Char(
        string='Kitchen Printer IP Address',
        help="IP address or hostname of the Epson printer in the kitchen."
    )
    epson_kitchen_printer_port = fields.Integer(
        string='Kitchen Printer Port',
        default=80,
        help="HTTP port of the kitchen Epson printer (default 80 for ePOS)."
    )
    epson_kitchen_device_id = fields.Char(
        string='Kitchen Device ID',
        default='local_printer',
        help="Device ID for kitchen ePOS-Print (usually 'local_printer')."
    )

    @api.model
    def get_logo_escpos_data(self, config_id):
        """
        Convert the receipt logo to ESC/POS raster format.
        Returns a list of byte values that can be sent to the printer.
        """
        config = self.browse(config_id)
        if not config.epson_receipt_logo:
            return []

        try:
            from PIL import Image
        except ImportError:
            _logger.warning("Pillow not installed - logo printing disabled")
            return []

        try:
            # Decode base64 image
            image_data = base64.b64decode(config.epson_receipt_logo)
            image = Image.open(io.BytesIO(image_data))

            # Convert to monochrome (1-bit)
            image = image.convert('L')  # Grayscale first
            image = image.point(lambda x: 0 if x < 128 else 255, '1')  # Threshold to B&W

            # Resize if too wide (max 576 for 80mm paper)
            max_width = 576
            if image.width > max_width:
                ratio = max_width / image.width
                new_height = int(image.height * ratio)
                image = image.resize((max_width, new_height), Image.LANCZOS)

            # Ensure width is multiple of 8
            width = (image.width + 7) // 8 * 8
            if width != image.width:
                new_image = Image.new('1', (width, image.height), 1)
                new_image.paste(image, (0, 0))
                image = new_image

            width_bytes = image.width // 8
            height = image.height

            # Build ESC/POS raster command
            # GS v 0 - Print raster bit image
            escpos_data = [
                0x1D, 0x76, 0x30, 0x00,  # GS v 0 m
                width_bytes & 0xFF, (width_bytes >> 8) & 0xFF,  # xL xH
                height & 0xFF, (height >> 8) & 0xFF,  # yL yH
            ]

            # Add image data (1 = black, 0 = white in ESC/POS, but PIL is opposite)
            pixels = list(image.getdata())
            for y in range(height):
                for x_byte in range(width_bytes):
                    byte = 0
                    for bit in range(8):
                        x = x_byte * 8 + bit
                        if x < len(pixels) // height:
                            pixel_index = y * image.width + x
                            if pixel_index < len(pixels) and pixels[pixel_index] == 0:
                                byte |= (0x80 >> bit)
                    escpos_data.append(byte)

            _logger.info(f"Generated logo ESC/POS data: {len(escpos_data)} bytes")
            return escpos_data

        except Exception as e:
            _logger.error(f"Error converting logo to ESC/POS: {e}")
            return []

    @api.model
    def action_print_to_epson(self, ip, port, payload):
        """
        Print to Epson printer using ePOS-Print XML API.
        
        :param ip: str, IP address
        :param port: int, Port number (80 for HTTP, 443 for HTTPS)
        :param payload: list of integers (ESC/POS bytes) or text content
        """
        _logger.info("=== action_print_to_epson called ===")
        _logger.info("IP: %s, Port: %s", ip, port)
        
        if not ip:
            return {'status': 'error', 'message': _('Printer IP is missing.')}

        # If payload is a list (ESC/POS bytes), ALWAYS use Raw Socket (Port 9100)
        # This prevents the ePOS XML conversion from corrupting the binary commands (bold, cut, etc.)
        if isinstance(payload, list):
            _logger.info("Binary payload detected (ESC/POS), using Raw Socket on port 9100")
            return self._print_with_socket(ip, 9100, payload)

        # First try ePOS HTTP API (most likely to work since Uber uses it)
        result = self._print_with_epos_api(ip, port or 80, payload)
        
        if result['status'] == 'success':
            return result
        
        # Fallback to raw socket if ePOS fails
        _logger.info("ePOS API failed, trying raw socket on port 9100...")
        return self._print_with_socket(ip, 9100, payload)

    def _print_with_epos_api(self, ip, port, payload):
        """
        Print using Epson ePOS-Print XML API over HTTP.
        """
        # Convert payload to printable text if it's ESC/POS bytes
        if isinstance(payload, list):
            # Extract readable text from ESC/POS bytes
            text_content = self._extract_text_from_escpos(payload)
        elif isinstance(payload, str):
            text_content = payload
        else:
            text_content = str(payload)

        _logger.info("Text to print: %s", text_content[:200])

        # Build ePOS-Print XML
        epos_xml = self._build_epos_xml(text_content)
        _logger.info("ePOS XML: %s", epos_xml[:500])

        # Try different ePOS endpoints
        endpoints = [
            f"http://{ip}:{port}/cgi-bin/epos/service.cgi?devid=local_printer&timeout=60000",
            f"http://{ip}:{port}/cgi-bin/epos/service.cgi?devid=local_printer",
            f"http://{ip}:{port}/cgi-bin/epos/service.cgi",
            f"http://{ip}:{port}/cgi-bin/fpgate.cgi",
        ]

        headers = {
            'Content-Type': 'text/xml; charset=utf-8',
            'SOAPAction': '""',
        }

        for url in endpoints:
            _logger.info("Trying ePOS endpoint: %s", url)
            try:
                response = requests.post(
                    url,
                    data=epos_xml,
                    headers=headers,
                    timeout=10,
                    verify=False  # Skip SSL verification for self-signed certs
                )
                _logger.info("Response status: %s", response.status_code)
                _logger.info("Response body: %s", response.text[:500] if response.text else "empty")

                if response.status_code == 200:
                    if 'success' in response.text.lower() or response.text == '' or '<response' in response.text:
                        _logger.info("ePOS print successful!")
                        return {'status': 'success'}
                    
            except requests.exceptions.Timeout:
                _logger.warning("Timeout on %s", url)
                continue
            except requests.exceptions.ConnectionError as e:
                _logger.warning("Connection error on %s: %s", url, e)
                continue
            except Exception as e:
                _logger.error("Error on %s: %s", url, e)
                continue

        return {'status': 'error', 'message': _('Could not connect to printer via ePOS API.')}

    def _build_epos_xml(self, text_content):
        """Build ePOS-Print XML for printing text."""
        # Split text into lines
        lines = text_content.strip().split('\n')
        
        # Build text elements
        text_elements = ""
        for line in lines:
            if line.strip():
                # Escape XML special characters
                escaped_line = (line
                    .replace('&', '&amp;')
                    .replace('<', '&lt;')
                    .replace('>', '&gt;')
                    .replace('"', '&quot;')
                    .replace("'", '&apos;'))
                text_elements += f'<text>{escaped_line}&#10;</text>\n'
            else:
                text_elements += '<feed unit="24"/>\n'

        # ePOS-Print XML envelope
        xml = f'''<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">
  <s:Body>
    <epos-print xmlns="http://www.epson-pos.com/schemas/2011/03/epos-print">
      <text align="center" font="font_a"/>
      {text_elements}
      <feed unit="48"/>
      <cut type="feed"/>
    </epos-print>
  </s:Body>
</s:Envelope>'''
        return xml

    def _extract_text_from_escpos(self, payload):
        """Extract readable text from ESC/POS byte array."""
        text = ""
        skip_next = 0
        
        for i, byte in enumerate(payload):
            if skip_next > 0:
                skip_next -= 1
                continue
                
            # Skip ESC commands
            if byte == 0x1B:  # ESC
                skip_next = 1  # Skip next byte (command)
                continue
            # Skip GS commands (usually 2-3 bytes)
            if byte == 0x1D:  # GS
                skip_next = 2
                continue
            # Newline
            if byte == 0x0A:
                text += "\n"
                continue
            # Printable ASCII
            if 32 <= byte < 127:
                text += chr(byte)
                
        return text

    def _print_with_socket(self, ip, port, payload):
        """Fallback: Print using raw socket connection."""
        _logger.info("Printing with raw socket to %s:%s", ip, port)
        
        # Convert payload to bytes
        if isinstance(payload, list):
            data = bytes(payload)
        elif isinstance(payload, str):
            data = payload.encode('utf-8')
        else:
            data = payload

        try:
            s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            s.settimeout(10)
            s.connect((ip, int(port)))
            s.sendall(data)
            s.close()
            _logger.info("Raw socket print successful")
            return {'status': 'success'}
        except Exception as e:
            _logger.error("Socket error: %s", e)
            return {'status': 'error', 'message': str(e)}

    @api.model
    def test_epson_connection(self, ip, port):
        """Test connectivity to the Epson printer's ePOS API."""
        _logger.info("Testing connection to %s:%s", ip, port)
        
        if not ip:
            return {'status': 'error', 'message': _('IP is required.')}

        # Try to access the printer's web interface
        try:
            response = requests.get(f"http://{ip}:{port or 80}/", timeout=5)
            if response.status_code == 200:
                return {'status': 'success', 'message': _('Printer web interface is reachable!')}
        except Exception as e:
            pass

        return {'status': 'error', 'message': _('Could not connect to printer.')}
