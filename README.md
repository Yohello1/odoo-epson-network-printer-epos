# Odoo POS Epson Printer Integration - User Guide

This module enables direct printing from Odoo POS to an Epson Network Printer using ESC/POS commands.

## Installation

1.  **Deploy Code**: Ensure the `pos_epson_printer` directory is in your Odoo addons path.
2.  **Update App List**: Log in to Odoo as Administrator, enable Developer Mode, go to **Apps**, click **"Update App List"**.
3.  **Install**: Search for "POS Epson Printer Integration" and click **Activate**.

## Configuration

> [!IMPORTANT]
> The Odoo Server itself must be able to reach the Printer's IP address.
> If using Odoo.sh or a Cloud Server, you might need a VPN or a local Proxy (IoT Box) mechanism if the printer is behind a NAT/Firewall. This module assumes **Direct Network Visibility** between Odoo Server and Printer.

1.  Go to **Point of Sale** -> **Configuration** -> **Settings**.
2.  Select your POS Configuration (e.g., "Shop").
3.  Scroll to the **Connected Devices** / **Other Devices** section.
4.  Enable **"Epson Network Printer"**.
5.  Enter the **Printer IP Address** (e.g., `192.168.1.100`) and **Port** (default `9100`).
6.  Save the settings.

## Hardware Setup

-   **Printer**: Epson TM-T88, TM-T20, or compatible ESC/POS thermal printer with an Ethernet/WiFi interface.
-   **Network**: 
    -   Assign a Static IP to the printer.
    -   Ensure port 9100 is open.

## Usage

1.  Open the **Point of Sale** session.
2.  Create an order and proceed to payment.
3.  Click **"Validate"**.
4.  The system will automatically generate ESC/POS commands and send them to the printer via the Odoo Server.
5.  If successful, the receipt will print and cut.
6.  If failed, an error popup will appear on the POS screen.

## Technical Details

-   **Protocol**: Socket-based TCP/IP (Raw).
-   **Format**: ESC/POS (Text, Bold, Cut).
-   **Architecture**: POS Client (JS) -> RPC -> Odoo Server (Python) -> Socket -> Printer.
