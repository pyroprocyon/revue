package com.revue.reviews.domain;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.List;
import java.util.Objects;
import org.jspecify.annotations.Nullable;

/**
 * The line of the day under Your climb, the same for every learner. {@code year} is when the words came out, and null
 * where nobody knows.
 */
public record DailyQuote(String text, String author, @Nullable Integer year) {
    private static final String RESOURCE = "/quotes/daily-quotes.tsv";
    private static final List<DailyQuote> ALL = read();

    /** The list starts again after its last quote. */
    public static DailyQuote on(LocalDate day) {
        return ALL.get(Math.floorMod(day.toEpochDay(), ALL.size()));
    }

    static List<DailyQuote> all() {
        return ALL;
    }

    /** Each line holds the quote, its author, its year and the work it was checked in, with tabs between them. */
    private static List<DailyQuote> read() {
        var resource = Objects.requireNonNull(DailyQuote.class.getResourceAsStream(RESOURCE), RESOURCE);
        try (var lines = new BufferedReader(new InputStreamReader(resource, StandardCharsets.UTF_8))) {
            return lines.lines().map(DailyQuote::parse).toList();
        } catch (IOException unreadable) {
            throw new UncheckedIOException(unreadable);
        }
    }

    private static DailyQuote parse(String line) {
        var parts = line.split("\t");
        return new DailyQuote(parts[0], parts[1], parts[2].isEmpty() ? null : Integer.valueOf(parts[2]));
    }
}
