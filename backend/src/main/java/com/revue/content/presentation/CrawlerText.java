package com.revue.content.presentation;

import static com.revue.content.presentation.PageMetadata.escape;

import com.revue.content.application.PublicSetService;
import com.revue.content.application.PublicSetSummary;
import com.revue.content.application.ReviewerGroup;
import java.util.List;
import java.util.function.Function;
import org.jspecify.annotations.Nullable;

/**
 * The readable text that a search page writes into the app's root element for crawlers that don't run JavaScript. The
 * app's stylesheet hides it, and React replaces it when the app starts, so learners never see it.
 */
final class CrawlerText {
    static final String SET_LIST_HEADING = "Reviewers";
    private static final String SET_LIST_LEAD = "Try a five-card practice session.";
    private static final String HOME_HEADING = "Get that ‘I know this’ feeling.";
    private static final String HOME_LEAD = "From Tuesday’s quiz to finals week, remember more.";
    private static final String HOME_TRIAL_NOTE = "Try 5 cards. No account needed.";
    private static final List<Benefit> STUDY_BENEFITS = List.of(
        new Benefit("Answer from memory.", "Then flip the card to check."),
        new Benefit("See what’s due today.", "Revue brings each card back on time."));
    private static final String ACES_HEADING = "Walk into class holding Aces.";
    private static final String ACE_MEANING = "Ace: a card likely to stick for a month or more.";
    private static final String START = "<main class=\"crawler-text\">\n";
    private static final String END = "</main>";

    private CrawlerText() {
    }

    private record Benefit(String title, String description) {
    }

    static String home(String setListPath, String howItWorksPath, String joinPath) {
        var html = new StringBuilder(START).append(element("h1", HOME_HEADING))
            .append('\n')
            .append(element("p", HOME_LEAD))
            .append('\n')
            .append(linkLine(setListPath, "Start studying"))
            .append(element("p", HOME_TRIAL_NOTE))
            .append('\n')
            .append("<ul>\n");
        for (var benefit : STUDY_BENEFITS) {
            html.append("<li>")
                .append(element("p", benefit.title()))
                .append(element("p", benefit.description()))
                .append("</li>\n");
        }
        return html.append("</ul>\n")
            .append(element("h2", ACES_HEADING))
            .append('\n')
            .append(element("p", ACE_MEANING))
            .append('\n')
            .append(linkLine(howItWorksPath, "How it works"))
            .append(linkLine(joinPath, "Create account"))
            .append(END)
            .toString();
    }

    static String setList(List<ReviewerGroup> groups, Function<PublicSetSummary, String> previewPath) {
        var html = new StringBuilder(START).append(element("h1", SET_LIST_HEADING))
            .append('\n')
            .append(element("p", SET_LIST_LEAD))
            .append('\n');
        boolean showsGroupTitles = groups.size() > 1;
        for (var group : groups) {
            if (showsGroupTitles) {
                html.append(element("h2", group.title())).append('\n');
            }
            html.append("<ul>\n");
            for (var set : group.reviewers()) {
                html.append("<li>")
                    .append(link(previewPath.apply(set), set.title()))
                    .append(element("p", set.description()))
                    .append("</li>\n");
            }
            html.append("</ul>\n");
        }
        return html.append(END).toString();
    }

    static String setPage(PublicSetSummary.Preview preview, @Nullable String trialPath, String setListPath) {
        var set = preview.summary();
        String details = set.subject() + " · " + cardCount(set.cardCount()) + " · Published by " + set.publisherName();
        var html = new StringBuilder(START).append(element("h1", set.title()))
            .append('\n')
            .append(element("p", set.description()))
            .append('\n')
            .append(element("p", details))
            .append('\n');
        String sampleQuestion = preview.sampleQuestion();
        if (sampleQuestion != null) {
            html.append(element("h2", "Sample question"))
                .append('\n')
                .append(element("p", sampleQuestion))
                .append('\n');
        }
        if (trialPath != null) {
            String trialLabel = "Try " + cardCount(PublicSetService.TRIAL_CARD_COUNT);
            html.append(linkLine(trialPath, trialLabel));
        }
        html.append(linkLine(setListPath, "All reviewers"));
        return html.append(END).toString();
    }

    private static String element(String tag, String text) {
        return "<" + tag + ">" + escape(text) + "</" + tag + ">";
    }

    private static String link(String path, String text) {
        return "<a href=\"" + escape(path) + "\">" + escape(text) + "</a>";
    }

    private static String linkLine(String path, String text) {
        return "<p>" + link(path, text) + "</p>\n";
    }

    private static String cardCount(long count) {
        return count == 1 ? "1 card" : count + " cards";
    }
}
