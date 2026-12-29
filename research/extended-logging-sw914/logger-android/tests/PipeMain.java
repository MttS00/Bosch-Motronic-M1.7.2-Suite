package it.mappab16.logger;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.io.StringWriter;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/** Solo collaudo sul PC: stesso dialogo testuale del logger C#, contro il firmware emulato. */
public final class PipeMain {
    public static void main(String[] args) throws IOException {
        List<Signals.ReadRange> ranges = new ArrayList<>();
        String output = null;
        int samples = 0;
        boolean mapSwitch = false;
        boolean stream = false;
        boolean stoppedThrottle = false;
        for (int i = 1; i < args.length; i++) {
            String value = args[i + 1];
            switch (args[i]) {
                case "--samples": samples = Integer.parseInt(value); break;
                case "--out": output = value; break;
                case "--profile":
                    if (mapSwitch || (value.equals("mapswitch") && !ranges.isEmpty()))
                        throw new IllegalArgumentException("MapSwitch non combinabile con altre letture.");
                    mapSwitch = value.equals("mapswitch");
                    stream = value.equals("stream") || value.equals("full");
                    stoppedThrottle = value.equals("full");
                    ranges.addAll(Signals.profile(value)); break;
                case "--read":
                    if (mapSwitch) throw new IllegalArgumentException("MapSwitch non combinabile con altre letture.");
                    String[] parts = value.split(":");
                    ranges.add(new Signals.ReadRange(Integer.parseInt(parts[0], 16), Integer.parseInt(parts[1]), false));
                    break;
                default: throw new IllegalArgumentException(args[i]);
            }
            i++;
        }
        if (ranges.isEmpty()) ranges = Signals.profile("fast");

        BufferedReader input = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
        ByteLink link = new ByteLink() {
            private String exchange(String line) throws IOException {
                System.out.print(line + "\n");
                System.out.flush();
                if (line.startsWith("W")) return "";
                String reply = input.readLine();
                if (reply == null) throw new IOException("Collegamento di prova chiuso.");
                return reply;
            }
            @Override public void writeByte(int value) throws IOException { exchange(String.format("W %02X", value)); }
            @Override public int readByte(int timeoutMillis) throws IOException {
                String reply = exchange("R");
                return reply.equals("T") ? -1 : Integer.parseInt(reply.substring(2), 16);
            }
            @Override public void sendSlowAddress(int address, int bitMillis) throws IOException { exchange(String.format("S %02X %d", address, bitMillis)); }
            @Override public void waitForBusIdle() { }
        };

        LogEngine engine = new LogEngine(new LogEngine.Listener() {
            @Override public void message(String text) { System.err.println(text); }
            @Override public void sessionStarted() { }
            @Override public void connectionLost() { }
            @Override public void sample(Map<Integer, Integer> values, int count, long millis) { }
        });
        StringWriter trace = new StringWriter();
        boolean completed;
        try (Writer csv = new OutputStreamWriter(Files.newOutputStream(Paths.get(output)), StandardCharsets.UTF_8)) {
            engine.stream = stream;
            engine.stoppedThrottle = stoppedThrottle;
            completed = engine.run(link, ranges, mapSwitch, samples, 5, csv, trace);
        }
        if (trace.getBuffer().length() > 0)
            Files.write(Paths.get(output.replaceAll("\\.csv$", ".trace.txt")), trace.toString().getBytes(StandardCharsets.UTF_8));
        System.exit(completed ? 0 : 1);
    }
}
