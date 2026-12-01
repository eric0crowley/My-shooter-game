package com.rageoffight.game;

import org.junit.Test;
import java.io.BufferedReader;
import java.io.StringReader;
import java.io.IOException;
import static org.junit.Assert.*;

public class LimitedLineReaderTest {
    private BufferedReader reader(String data) { return new BufferedReader(new StringReader(data)); }
    @Test public void handlesMultipleUnicodeLinesAndEof() throws Exception {
        BufferedReader in = reader("{\"text\":\"سلام\"}\nabc\r\nlast");
        assertEquals("{\"text\":\"سلام\"}", LimitedLineReader.readLine(in, 30));
        assertEquals("abc", LimitedLineReader.readLine(in, 30));
        assertEquals("last", LimitedLineReader.readLine(in, 30));
        assertNull(LimitedLineReader.readLine(in, 30));
    }
    @Test public void acceptsExactLimit() throws Exception {
        assertEquals("1234", LimitedLineReader.readLine(reader("1234\r\n"), 4));
    }
    @Test(expected = IOException.class) public void rejectsUnterminatedOversizedLine() throws Exception {
        LimitedLineReader.readLine(reader("12345"), 4);
    }
}
