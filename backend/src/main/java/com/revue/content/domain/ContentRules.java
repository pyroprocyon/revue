package com.revue.content.domain;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.MatchResult;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.jspecify.annotations.Nullable;

/**
 * The publishing rules for shared sets (plan section 5), checked across every set file together. The loader runs them
 * before it changes anything, and {@code PublicContentTests} runs them on the real files in CI, so a broken file fails
 * the build before it can be deployed.
 *
 * <p>Approvals, content hashes and {@code answer_revision} are deferred with the MVP (plan section 14, "MVP first"), so
 * these rules don't cover them yet.
 */
public final class ContentRules {

    /** Lowercase words joined by hyphens, so keys stay stable and safe to use in links. */
    private static final Pattern KEY = Pattern.compile("[a-z0-9]++(?:-[a-z0-9]++)*+");

    private static final int MAX_TITLE = 100;

    private static final int MAX_DESCRIPTION = 300;

    private static final int MAX_QUESTION = 500;

    private static final int MAX_ANSWER = 190;

    private static final int MAX_EXPLANATION = 2000;

    private static final int MAX_MEMORY_HOOK = 300;

    private static final int MAX_SOURCE = 500;

    private static final Pattern WEB_ADDRESS = Pattern
        .compile("(?:https?://|www\\.)[^\\p{IsWhite_Space}\\x{FEFF}]++", Pattern.CASE_INSENSITIVE);

    private static final String HTTPS = "https://";

    private static final String NOT_A_DOMAIN_NAME = " must name its site by a domain such as www.example.org, "
        + "written in English letters, with no user name, port, IP address or xn-- label, "
        + "and with a space, /, ? or # right after the domain";

    private static final Pattern END_OF_HOST = Pattern.compile("[/?#]");

    private static final String MARKS_AFTER_AN_ADDRESS = ".,;:!?\"'…。，、)]}>）”’»";

    private static final Pattern HOST_LABEL = Pattern.compile("(?!xn--)[a-z0-9_-]++", Pattern.CASE_INSENSITIVE);

    private static final Pattern TOP_LEVEL_DOMAIN = Pattern.compile("[a-z][a-z0-9-]++", Pattern.CASE_INSENSITIVE);

    private ContentRules() {
    }

    /** Adds every rule each set breaks to {@code problems}. */
    public static void check(List<SetDefinition> sets, List<String> problems) {
        Map<String, String> fileBySetKey = new HashMap<>();
        Map<String, String> fileByCardKey = new HashMap<>();
        for (SetDefinition set : sets) {
            String file = set.sourceName();
            checkKey(set.setKey(), file + ": set_key", problems);
            String otherFile = fileBySetKey.putIfAbsent(set.setKey(), file);
            if (otherFile != null) {
                problems.add(file + ": set_key " + set.setKey() + " is also used in " + otherFile);
            }
            checkText(set.title(), MAX_TITLE, file + ": title", problems);
            checkText(set.description(), MAX_DESCRIPTION, file + ": description", problems);
            checkText(set.publisher(), MAX_TITLE, file + ": publisher", problems);
            checkText(set.subject(), MAX_TITLE, file + ": subject", problems);

            Set<String> questions = new HashSet<>();
            for (CardDefinition card : set.cards()) {
                String label = file + ", card " + card.key();
                checkKey(card.key(), label + ": key", problems);
                String fileWithKey = fileByCardKey.putIfAbsent(card.key(), file);
                if (fileWithKey != null) {
                    problems.add(label + ": key is also used in " + fileWithKey);
                }
                checkText(card.question(), MAX_QUESTION, label + ": question", problems);
                if (!questions.add(card.question().strip())) {
                    problems.add(label + ": another card in this set asks the same question");
                }
                checkText(card.answer(), MAX_ANSWER, label + ": answer", problems);
                checkOptionalText(card.explanation(), MAX_EXPLANATION, label + ": explanation", problems);
                checkOptionalText(card.memoryHook(), MAX_MEMORY_HOOK, label + ": memory_hook", problems);
                checkText(card.source(), MAX_SOURCE, label + ": source", problems);
                checkSourceAddresses(card.source(), label + ": source", problems);
            }
        }
    }

    private static void checkKey(String key, String label, List<String> problems) {
        if (!KEY.matcher(key).matches()) {
            problems.add(label + " must be lowercase letters and digits joined by hyphens, such as why-sweating-cools");
        }
    }

    /** An optional field may be left out, but when it is written it follows the same rules. */
    private static void checkOptionalText(@Nullable String text, int maxLength, String label, List<String> problems) {
        if (text != null) {
            checkText(text, maxLength, label, problems);
        }
    }

    private static void checkText(@Nullable String text, int maxLength, String label, List<String> problems) {
        if (text == null) {
            problems.add(label + " is missing");
        } else if (text.isBlank()) {
            problems.add(label + " must not be blank");
        } else if (text.length() > maxLength) {
            problems.add(label + " is longer than " + maxLength + " characters");
        }
    }

    /**
     * Every learner who opens a shared set sees its source links, so each address must open over https and name its
     * site by a plain domain. A user name, port, IP address or lookalike letter can open a different site from the one
     * the text appears to name. An address can begin anywhere, even inside the path of the address before it, because
     * the card page starts a link after punctuation such as a comma.
     */
    private static void checkSourceAddresses(@Nullable String source, String label, List<String> problems) {
        if (source == null || source.length() > MAX_SOURCE) {
            return;
        }
        Matcher addresses = WEB_ADDRESS.matcher(source);
        int from = 0;
        while (addresses.find(from)) {
            from = resumeAfterChecking(addresses, label, problems);
        }
    }

    private static int resumeAfterChecking(MatchResult found, String label, List<String> problems) {
        String address = withoutTrailingMarks(found.group());
        if (!address.regionMatches(true, 0, HTTPS, 0, HTTPS.length())) {
            problems.add(label + " address " + address + " must start with " + HTTPS);
            return found.end();
        }
        String host = END_OF_HOST.split(address.substring(HTTPS.length()), 2)[0];
        if (!isDomainName(host)) {
            problems.add(label + " address " + address + NOT_A_DOMAIN_NAME);
            return found.end();
        }
        return found.start() + HTTPS.length() + host.length();
    }

    private static String withoutTrailingMarks(String address) {
        int end = address.length();
        while (end > 0 && MARKS_AFTER_AN_ADDRESS.indexOf(address.charAt(end - 1)) >= 0) {
            end--;
        }
        return address.substring(0, end);
    }

    private static boolean isDomainName(String host) {
        String[] labels = host.split("\\.", -1);
        return labels.length > 1
            && Arrays.stream(labels).allMatch(HOST_LABEL.asMatchPredicate())
            && TOP_LEVEL_DOMAIN.matcher(labels[labels.length - 1]).matches();
    }

    /** Rejects moving an existing card key into another published set. */
    public static void checkOwnership(List<SetDefinition> files, Map<String, String> ownerByCard) {
        List<String> problems = new ArrayList<>();
        for (SetDefinition file : files) {
            for (CardDefinition card : file.cards()) {
                String owner = ownerByCard.get(card.key());
                if (owner == null || owner.equals(file.setKey())) {
                    continue;
                }
                String problem = "%s, card %s: key belongs to set %s; a card can't move between sets"
                    .formatted(file.sourceName(), card.key(), owner);
                problems.add(problem);
            }
        }
        if (!problems.isEmpty()) {
            throw new InvalidContentException(problems);
        }
    }
}
