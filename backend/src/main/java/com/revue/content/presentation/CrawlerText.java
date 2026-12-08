package com.revue.content.presentation;

import static com.revue.content.presentation.PageMetadata.escape;

import com.revue.content.application.PublicSetService;
import com.revue.content.application.PublicSetSummary;
import java.util.List;
import org.jspecify.annotations.Nullable;

/**
 * The readable text that a search page writes into the app's root element for crawlers that don't run JavaScript. The
 * app's stylesheet hides it, and React replaces it when the app starts, so learners never see it.
 */
final class CrawlerText {
    static final String SET_LIST_HEADING = "Reviewers";
    private static final String SET_LIST_LEAD = "Try a five-card practice session.";
    private static final String START = "<main class=\"crawler-text\">\n";
    private static final String END = "</main>";

    private CrawlerText() {
    }

    /** One set in the list, with the path of its preview. */
    record SetLink(String title, String description, String path) {
    }

    static String setList(List<SetLink> sets) {
        var html = new StringBuilder(START).append(element("h1", SET_LIST_HEADING))
            .append('\n')
            .append(element("p", SET_LIST_LEAD))
            .append('\n')
            .append("<ul>\n");
        for (var set : sets) {
            html.append("<li>")
                .append(link(set.path(), set.title()))
                .append(element("p", set.description()))
                .append("</li>\n");
        }
        return html.append("</ul>\n").append(END).toString();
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
            html.append("<p>").append(link(trialPath, trialLabel)).append("</p>\n");
        }
        html.append("<p>").append(link(setListPath, "All reviewers")).append("</p>\n");
        return html.append(END).toString();
    }

    private static String element(String tag, String text) {
        return "<" + tag + ">" + escape(text) + "</" + tag + ">";
    }

    private static String link(String path, String text) {
        return "<a href=\"" + escape(path) + "\">" + escape(text) + "</a>";
    }

    private static String cardCount(long count) {
        return count == 1 ? "1 card" : count + " cards";
    }
}
