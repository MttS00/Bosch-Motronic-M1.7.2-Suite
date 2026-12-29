package it.mappab16.logger;

import android.hardware.usb.UsbConstants;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbDeviceConnection;
import android.hardware.usb.UsbEndpoint;
import android.hardware.usb.UsbInterface;
import android.hardware.usb.UsbManager;
import android.os.Process;
import android.os.SystemClock;

import java.io.Closeable;
import java.io.IOException;

/** Cavo K+DCAN con FTDI FT232R, 9600 8N1, senza driver di sistema. */
final class FtdiLink implements ByteLink, Closeable {
    static final int VENDOR_ID = 0x0403;
    static final int PRODUCT_ID = 0x6001;

    private static final int RESET = 0, MODEM_CONTROL = 1, FLOW_CONTROL = 2, BAUD_RATE = 3, DATA = 4, LATENCY = 9;
    private static final int PURGE_RECEIVE = 1, PURGE_TRANSMIT = 2;
    private static final int DIVISOR_9600 = 0x4138;
    private static final int FORMAT_8N1 = 0x0008;
    private static final int BREAK_ON = 0x4000;
    private static final int SLOW_BIT_MILLIS = 200;
    private static final int BUS_IDLE_MILLIS = 2600;

    private final UsbDeviceConnection connection;
    private final UsbInterface usbInterface;
    private final UsbEndpoint input;
    private final UsbEndpoint output;
    private final byte[] pending = new byte[4096];
    private int head, tail;

    FtdiLink(UsbManager manager, UsbDevice device) throws IOException {
        usbInterface = device.getInterface(0);
        UsbEndpoint in = null, out = null;
        for (int i = 0; i < usbInterface.getEndpointCount(); i++) {
            UsbEndpoint endpoint = usbInterface.getEndpoint(i);
            if (endpoint.getType() != UsbConstants.USB_ENDPOINT_XFER_BULK) continue;
            if (endpoint.getDirection() == UsbConstants.USB_DIR_IN) in = endpoint;
            else out = endpoint;
        }
        if (in == null || out == null) throw new IOException("Cavo USB non riconosciuto.");
        input = in;
        output = out;
        connection = manager.openDevice(device);
        if (connection == null) throw new IOException("Permesso USB mancante.");
        try {
            if (!connection.claimInterface(usbInterface, true)) throw new IOException("Cavo USB occupato.");
            control(RESET, 0);
            control(BAUD_RATE, DIVISOR_9600);
            control(DATA, FORMAT_8N1);
            control(FLOW_CONTROL, 0);
            control(MODEM_CONTROL, 0x0100); // DTR basso, come nel logger per PC
            control(MODEM_CONTROL, 0x0200); // RTS basso
            control(LATENCY, 1);
            purge();
        } catch (IOException e) {
            close();
            throw e;
        }
    }

    private void control(int request, int value) throws IOException {
        if (connection.controlTransfer(0x40, request, value, 0, null, 0, 1000) < 0)
            throw new IOException("Comunicazione con il cavo interrotta.");
    }

    private void purge() throws IOException {
        control(RESET, PURGE_RECEIVE);
        control(RESET, PURGE_TRANSMIT);
        head = tail = 0;
    }

    @Override public void writeByte(int value) throws IOException {
        byte[] data = { (byte) value };
        if (connection.bulkTransfer(output, data, 1, 1000) != 1) throw new IOException("Invio al cavo non riuscito.");
    }

    @Override public int readByte(int timeoutMillis) throws IOException {
        long deadline = SystemClock.elapsedRealtime() + timeoutMillis;
        int packet = input.getMaxPacketSize();
        byte[] raw = new byte[packet];
        while (head == tail) {
            int count = connection.bulkTransfer(input, raw, raw.length, 20);
            // Ogni pacchetto FTDI inizia con due byte di stato.
            if (count > 2) {
                head = 0;
                tail = count - 2;
                System.arraycopy(raw, 2, pending, 0, tail);
            } else if (SystemClock.elapsedRealtime() > deadline) {
                return -1;
            }
        }
        return pending[head++] & 0xFF;
    }

    @Override public void sendSlowAddress(int address) throws IOException {
        // Bit di start basso, otto bit dal meno significativo, stop alto; BREAK = linea bassa.
        int[] bits = new int[10];
        for (int i = 0; i < 8; i++) bits[i + 1] = (address >> i) & 1;
        bits[9] = 1;
        int priority = Process.getThreadPriority(Process.myTid());
        Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO);
        try {
            long start = SystemClock.elapsedRealtime();
            for (int i = 0; i < bits.length; i++) {
                control(DATA, bits[i] == 0 ? FORMAT_8N1 | BREAK_ON : FORMAT_8N1);
                // Il bit di stop non viene atteso: la risposta della centralina non va scartata.
                if (i == bits.length - 1) break;
                long next = start + (i + 1) * SLOW_BIT_MILLIS;
                while (SystemClock.elapsedRealtime() < next - 2) SystemClock.sleep(1);
                while (SystemClock.elapsedRealtime() < next) { /* attesa attiva sugli ultimi millisecondi */ }
            }
            control(RESET, PURGE_RECEIVE);
            head = tail = 0;
        } finally {
            control(DATA, FORMAT_8N1);
            Process.setThreadPriority(priority);
        }
    }

    @Override public void waitForBusIdle() throws IOException {
        SystemClock.sleep(BUS_IDLE_MILLIS);
        purge();
    }

    @Override public void close() {
        connection.releaseInterface(usbInterface);
        connection.close();
    }
}
