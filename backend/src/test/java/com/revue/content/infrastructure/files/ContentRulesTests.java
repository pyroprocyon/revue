package com.revue.content.infrastructure.files;

import static org.assertj.core.api.Assertions.assertThat;

import com.revue.content.domain.CardDefinition;
import com.revue.content.domain.ContentRules;
import com.revue.content.domain.SetDefinition;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;

/**
 * Publishing rules for shared sets: a question, answer and source are required. Explanations and memory hooks are
 * optional but follow the rules when written. A web address in a source must use https and name its site by a plain
 * domain. Keys are unique across files, and a set cannot repeat a question. Each case breaks one rule of a valid file.
 */
class ContentRulesTests {

    private static final String VALID = """
        set_key: test-set
        title: Test Set
        description: A set for tests.
        publisher: Revue
        subject: Science
        cards:
          - key: card-one
            question: What is one?
            answer: One.
            source: A plain source.
          - key: card-two
            question: What is two?
            answer: Two.
            explanation: Because two comes second.
            memory_hook: Two shoes.
            source: A source.
        """;

    @Test
    void theValidFileParsesWithNoProblems() {
        List<String> problems = new ArrayList<>();

        SetDefinition set = ContentParser.parse("test.yaml", VALID, problems);
        ContentRules.check(List.of(set), problems);

        assertThat(problems).isEmpty();
        assertThat(set.setKey()).isEqualTo("test-set");
        assertThat(set.cards()).extracting(CardDefinition::key).containsExactly("card-one", "card-two");
        CardDefinition plain = set.cards().get(0);
        assertThat(plain.explanation()).isNull();
        assertThat(plain.source()).isEqualTo("A plain source.");
        assertThat(plain.memoryHook()).isNull();
    }

    @Test
    void longKeysAreCheckedWithoutRecursiveBacktracking() {
        String key = "a-".repeat(10_000) + "z";
        assertThat(problemsFor(VALID.replace("test-set", key))).isEmpty();
        assertThat(problemsFor(VALID.replace("test-set", key + "-"))).anySatisfy(
            problem -> assertThat(problem).contains("must be lowercase letters and digits joined by hyphens"));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("brokenFiles")
    void theFileThatBreaksOneRuleIsReported(String rule, String yaml, String expectedProblem) {
        assertThat(problemsFor(yaml)).anySatisfy(problem -> assertThat(problem).contains(expectedProblem));
    }

    static Stream<Arguments> brokenFiles() {
        return Stream.of(
            broken("missing answer", "    answer: One.\n", "", "card card-one: answer is missing"),
            broken(
                "answer too long",
                "    answer: One.",
                "    answer: " + "a".repeat(191),
                "answer is longer than 190 characters"),
            broken("missing source", "    source: A plain source.\n", "", "source is missing"),
            broken("null source", "    source: A plain source.", "    source: null", "source is missing"),
            broken("source given as a number", "    source: A plain source.", "    source: 12", "source must be text"),
            broken(
                "source too long",
                "    source: A plain source.",
                "    source: " + "x".repeat(501),
                "source is longer than 500 characters"),
            brokenSource("http address", "Example: http://www.example.com/page", "must start with https://"),
            brokenSource("upper-case http address", "HTTP://EXAMPLE.ORG", "must start with https://"),
            brokenSource("www address without https", "Example: www.example.com/page", "must start with https://"),
            brokenSource("address inside a mail address", "Write to me@www.example.com", "must start with https://"),
            brokenSource(
                "second address over http",
                "Example: https://www.example.com and http://example.org",
                "address http://example.org must start with https://"),
            brokenSource(
                "address with a user name",
                "Wikipedia: https://www.wikipedia.org@evil.example/login",
                "must name its site by a domain"),
            brokenSource("IP address", "Router: https://192.168.0.1/admin", "must name its site by a domain"),
            brokenSource("one-word host", "Notes: https://localhost/page", "must name its site by a domain"),
            brokenSource("address with a port", "https://www.example.com:8443/page", "must name its site by a domain"),
            brokenSource(
                "lookalike Cyrillic letter",
                "Wikipedia: https://www.wikipediа.org",
                "must name its site by a domain"),
            brokenSource(
                "lookalike written as an xn-- label",
                "Wikipedia: https://www.xn--wikipedi-86g.org",
                "must name its site by a domain"),
            brokenSource(
                "Kelvin sign that lower-cases to k",
                "Wikipedia: https://www.wiKipedia.org",
                "must name its site by a domain"),
            brokenSource(
                "lookalike joined to an earlier address",
                "Notes-https://example.org/a,https://www.wikipediа.org/login",
                "address https://www.wikipediа.org/login must name its site by a domain"),
            brokenSource(
                "http address joined to an earlier address",
                "Notes-https://example.org/a,http://evil.example/login",
                "address http://evil.example/login must start with https://"),
            brokenSource(
                "address after an invisible zero-width no-break space",
                "https://example.org\uFEFFhttps://www.wikipediа.org",
                "address https://www.wikipediа.org must name its site by a domain"),
            brokenSource(
                "http address inside the path of another address",
                "Archive: https://web.archive.org/web/2019/http://www.example.com",
                "address http://www.example.com must start with https://"),
            brokenSource(
                "backslash before a user name",
                "https://evil.example\\@www.wikipedia.org/login",
                "must name its site by a domain"),
            brokenSource(
                "mark inside the host before a path",
                "https://example.org)/page",
                "must name its site by a domain"),
            broken("missing subject", "subject: Science\n", "", "subject is missing"),
            broken("blank question", "question: What is one?", "question: ' '", "question must not be blank"),
            broken(
                "blank explanation",
                "    explanation: Because two comes second.",
                "    explanation: ' '",
                "explanation must not be blank"),
            broken("blank source", "    source: A source.", "    source: ' '", "source must not be blank"),
            broken(
                "key ideas, which cards no longer have",
                "    explanation: Because two comes second.",
                "    key_ideas:\n      - The number two\n    explanation: Because two comes second.",
                "unknown field key_ideas"),
            broken("same question twice", "What is two?", "What is one?", "asks the same question"),
            broken(
                "misspelled field",
                "    explanation: Because two",
                "    explaination: Because two",
                "unknown field explaination"),
            broken("unquoted yes as an answer", "    answer: One.", "    answer: yes", "answer must be text"),
            broken("key with spaces", "key: card-one", "key: Card One", "lowercase letters and digits"),
            broken("field given twice", "    answer: One.", "    answer: One.\n    answer: Uno.", "not valid YAML"));
    }

    @Test
    void theCardKeyUsedInTwoFilesIsReported() {
        String other = VALID.replace("set_key: test-set", "set_key: other-set")
            .replace("key: card-two", "key: card-three");

        assertThat(problemsFor(VALID, other))
            .anySatisfy(problem -> assertThat(problem).contains("card card-one: key is also used in file-0.yaml"));
    }

    @Test
    void theSetKeyUsedInTwoFilesIsReported() {
        String other = VALID.replace("key: card-one", "key: card-five").replace("key: card-two", "key: card-six");

        assertThat(problemsFor(VALID, other))
            .anySatisfy(problem -> assertThat(problem).contains("set_key test-set is also used in file-0.yaml"));
    }

    @ParameterizedTest(name = "{0}")
    @ValueSource(strings = {"Book, page 12",
        "ASEAN Centre for Biodiversity: https://www.aseanbiodiversity.org/asean-heritage-parks/mt-apo/",
        "PAGASA (https://www.pagasa.dost.gov.ph).", "See https://example.org, page 3",
        "HTTPS://WWW.EXAMPLE.ORG/Page?q=1#top", "Two sites: https://example.org and https://www.example.com/a_(b)",
        "\"Noli Me Tangere\": https://example.org/noli", "DepEd （https://www.deped.gov.ph）", "https://example.org?q=1",
        "https://example.org#top", "Two sites: https://example.org\u00A0https://www.example.com",
        "Two sites: https://example.org\uFEFFhttps://www.example.com",
        "Archive: https://web.archive.org/web/2019/https://www.example.com/page"})
    void sourcesWithoutAddressesOrWithHttpsDomainAddressesArePublished(String source) {
        assertThat(problemsFor(withSource(source))).isEmpty();
    }

    @Test
    void addressWithTwoAddressStartsIsReportedOnce() {
        assertThat(problemsFor(withSource("Example: http://www.example.com/page"))).containsExactly(
            "file-0.yaml, card card-one: source address http://www.example.com/page must start with https://");
    }

    @Test
    void sourceOverTheLengthLimitReportsOnlyItsLength() {
        String source = "Notes-http://example.org/" + "a,https://www.example.org/".repeat(20);

        assertThat(problemsFor(withSource(source))).singleElement()
            .asString()
            .contains("source is longer than 500 characters");
    }

    private static Arguments brokenSource(String rule, String source, String expectedProblem) {
        return Arguments.of(rule, withSource(source), expectedProblem);
    }

    private static String withSource(String source) {
        String yaml = VALID.replace("    source: A plain source.", "    source: '" + source + "'");
        assertThat(yaml).isNotEqualTo(VALID);
        return yaml;
    }

    private static Arguments broken(String rule, String find, String replaceWith, String expectedProblem) {
        assertThat(VALID).as(rule).contains(find);
        return Arguments
            .of(rule, VALID.replaceFirst(Pattern.quote(find), Matcher.quoteReplacement(replaceWith)), expectedProblem);
    }

    private static List<String> problemsFor(String... yamls) {
        List<String> problems = new ArrayList<>();
        List<SetDefinition> sets = new ArrayList<>();
        for (int i = 0; i < yamls.length; i++) {
            SetDefinition set = ContentParser.parse("file-" + i + ".yaml", yamls[i], problems);
            if (set != null) {
                sets.add(set);
            }
        }
        ContentRules.check(sets, problems);
        return problems;
    }
}
