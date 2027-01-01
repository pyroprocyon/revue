package com.revue.reviews.domain;

import java.text.Normalizer;
import java.util.Arrays;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.stream.Stream;

/**
 * Decides whether a deck's name may appear on a public link, because group chats show it under Revue's picture. Only
 * whole words count. Words that courses or names also use stay allowed, such as body parts, Moby Dick and Lady Gaga.
 */
public final class SharedDeckName {
    private static final Set<String> BLOCKED_WORDS = Set.of(
        "asshole",
        "bitch",
        "bobita",
        "bobo",
        "bobong",
        "bullshit",
        "cunt",
        "faggot",
        "fuck",
        "fucker",
        "fucking",
        "gago",
        "gagong",
        "hindot",
        "inutil",
        "kantot",
        "kantutan",
        "kupal",
        "motherfucker",
        "nigga",
        "nigger",
        "pakyu",
        "pekpek",
        "pokpok",
        "porn",
        "puta",
        "putang",
        "putangina",
        "shit",
        "slut",
        "tanga",
        "tangang",
        "tangina",
        "tarantado",
        "ulol",
        "whore");
    /** Bandura's Bobo doll experiment is in every introduction to psychology. */
    private static final Pattern COURSE_PHRASES = Pattern.compile("\\bbobo dolls?\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern ACCENTS = Pattern.compile("\\p{M}+");
    /** A doubled letter inside a word can be its spelling, as in tangga, the Filipino word for a ladder. */
    private static final Pattern STRETCHED_LETTER = Pattern.compile("(\\p{L})\\1(?:\\1+|$)");
    private static final Pattern NOT_LETTERS = Pattern.compile("[^\\p{L}\\p{M}]+");
    private static final Pattern NOT_WRITTEN_AS_LETTERS = Pattern.compile("[^\\p{L}\\p{M}013457@$]+");

    private SharedDeckName() {
    }

    /** The first word that keeps the name off a public link, as the learner wrote it. */
    public static Optional<String> blockedWord(String title) {
        String checked = COURSE_PHRASES.matcher(title).replaceAll(" ");
        return Stream
            .concat(Arrays.stream(NOT_LETTERS.split(checked)), Arrays.stream(NOT_WRITTEN_AS_LETTERS.split(checked)))
            .filter(word -> BLOCKED_WORDS.contains(compared(word)))
            .findFirst();
    }

    private static String compared(String word) {
        String letters = ACCENTS.matcher(Normalizer.normalize(word, Normalizer.Form.NFKD))
            .replaceAll("")
            .toLowerCase(Locale.ROOT)
            .replace('0', 'o')
            .replace('1', 'i')
            .replace('3', 'e')
            .replace('4', 'a')
            .replace('5', 's')
            .replace('7', 't')
            .replace('@', 'a')
            .replace('$', 's');
        return STRETCHED_LETTER.matcher(letters).replaceAll("$1");
    }
}
