package com.rageoffight.game;

import java.io.BufferedReader;
import java.io.IOException;

/** Reads newline-delimited messages without allocating an unbounded line first. */
public final class LimitedLineReader {
    private LimitedLineReader() {}

    public static String readLine(BufferedReader reader, int maxChars) throws IOException {
        if (maxChars < 1) throw new IllegalArgumentException("maxChars must be positive");
        StringBuilder result = new StringBuilder(Math.min(maxChars, 256));
        int ch;
        while ((ch = reader.read()) != -1) {
            if (ch == '\n') break;
            if (ch == '\r') {
                reader.mark(1);
                if (reader.read() != '\n') reader.reset();
                break;
            }
            if (result.length() >= maxChars) throw new IOException("Network message too long");
            result.append((char) ch);
        }
        if (ch == -1 && result.length() == 0) return null;
        return result.toString();
    }
}
