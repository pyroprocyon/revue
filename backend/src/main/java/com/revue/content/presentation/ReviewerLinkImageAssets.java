package com.revue.content.presentation;

import java.awt.Font;
import java.awt.FontFormatException;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.zip.DataFormatException;
import java.util.zip.Inflater;
import javax.imageio.ImageIO;

/**
 * Builds the link image files that the jar ships, so the repository holds no binary that a secret scan would skip.
 * Maven runs it after compiling. It turns the Inter WOFF file into TrueType, because Java can't read WOFF, and draws
 * the background that every link image starts from.
 */
final class ReviewerLinkImageAssets {
    private static final int WOFF_SIGNATURE = 0x774F4646;
    private static final int WOFF_HEADER = 44;
    private static final int WOFF_TABLE_ENTRY = 20;
    private static final int SFNT_HEADER = 12;
    private static final int SFNT_TABLE_RECORD = 16;

    private ReviewerLinkImageAssets() {
    }

    /** Arguments: the WOFF file, then the compiled classes folder to write into. */
    static void main(String[] args) throws IOException, FontFormatException {
        Path woff = Path.of(args[0]);
        Path classes = Path.of(args[1]);
        var typeface = classes.resolve(ReviewerLinkImageDrawing.TYPEFACE_RESOURCE);
        Files.createDirectories(typeface.getParent());
        Files.write(typeface, trueType(Files.readAllBytes(woff)));
        var background = classes.resolve(ReviewerLinkImageDrawing.BACKGROUND_RESOURCE);
        Files.createDirectories(background.getParent());
        var drawn = ReviewerLinkImageDrawing.drawBackground(Font.createFont(Font.TRUETYPE_FONT, typeface.toFile()));
        if (!ImageIO.write(drawn, "png", background.toFile())) {
            throw new IOException("No PNG writer for the link image background");
        }
    }

    /** WOFF 1.0 is a TrueType file with each table compressed by zlib: https://www.w3.org/TR/WOFF/. */
    static byte[] trueType(byte[] woff) throws IOException {
        var source = ByteBuffer.wrap(woff);
        if (source.getInt(0) != WOFF_SIGNATURE) {
            throw new IOException("Not a WOFF 1.0 font");
        }
        int tables = Short.toUnsignedInt(source.getShort(12));
        int selector = 31 - Integer.numberOfLeadingZeros(tables);
        int searchRange = (1 << selector) * SFNT_TABLE_RECORD;
        var header = ByteBuffer.allocate(SFNT_HEADER + tables * SFNT_TABLE_RECORD)
            .putInt(source.getInt(4))
            .putShort((short) tables)
            .putShort((short) searchRange)
            .putShort((short) selector)
            .putShort((short) (tables * SFNT_TABLE_RECORD - searchRange));
        var data = new ByteArrayOutputStream();
        for (int table = 0; table < tables; table++) {
            int entry = WOFF_HEADER + table * WOFF_TABLE_ENTRY;
            int offset = source.getInt(entry + 4);
            int compressedLength = source.getInt(entry + 8);
            int length = source.getInt(entry + 12);
            header.putInt(source.getInt(entry))
                .putInt(source.getInt(entry + 16))
                .putInt(header.capacity() + data.size())
                .putInt(length);
            data.write(tableBytes(woff, offset, compressedLength, length));
            data.write(new byte[(4 - length % 4) % 4]);
        }
        var trueType = new ByteArrayOutputStream(header.capacity() + data.size());
        trueType.write(header.array());
        data.writeTo(trueType);
        return trueType.toByteArray();
    }

    private static byte[] tableBytes(byte[] woff, int offset, int compressedLength, int length) throws IOException {
        if (compressedLength == length) {
            return Arrays.copyOfRange(woff, offset, offset + length);
        }
        var inflater = new Inflater();
        try {
            inflater.setInput(woff, offset, compressedLength);
            var table = new byte[length];
            int filled = 0;
            while (filled < length && !inflater.finished()) {
                int read = inflater.inflate(table, filled, length - filled);
                if (read == 0 && (inflater.needsInput() || inflater.needsDictionary())) {
                    break;
                }
                filled += read;
            }
            if (filled != length) {
                throw new IOException("A WOFF table is shorter than its stated length");
            }
            return table;
        } catch (DataFormatException ex) {
            throw new IOException("A WOFF table isn't valid zlib data", ex);
        } finally {
            inflater.end();
        }
    }
}
