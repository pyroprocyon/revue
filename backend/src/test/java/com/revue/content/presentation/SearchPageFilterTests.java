package com.revue.content.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.revue.content.application.LinkTeaser;
import com.revue.content.application.LinkedDeck;
import com.revue.content.application.PublicSetService;
import com.revue.content.application.PublicSetSummary;
import com.revue.content.application.ReviewerGroup;
import com.revue.content.application.SharedDeckPage;
import com.revue.content.application.SharedDeckService;
import com.revue.shared.presentation.BrowserRoutes;
import java.nio.charset.StandardCharsets;
import java.sql.SQLTransientConnectionException;
import java.time.LocalDate;
import java.util.Collections;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.Semaphore;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.CannotGetJdbcConnectionException;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import tools.jackson.databind.json.JsonMapper;

class SearchPageFilterTests {
    private static final String SITE = "https://revuetayo.com";
    private static final LinkTeaser TEASER = new LinkTeaser("philippine-history", "Who wrote Noli Me Tangere?");
    private static final PublicSetSummary.Preview HISTORY = new PublicSetSummary.Preview(
        new PublicSetSummary(
            "philippine-history",
            "Philippine History",
            "Five moments every Filipino student meets in class.",
            "Revue",
            "History",
            5,
            true,
            "6",
            false),
        "Who led the Battle of Mactan?",
        TEASER);

    private static final PublicSetSummary BUDGET = new PublicSetSummary(
        "kasya-ba",
        "Kasya Ba?",
        "May ₱70 ka.",
        "Revue",
        "Practical Math",
        5,
        true,
        "b",
        true);

    private final PublicSetService catalog = mock(PublicSetService.class);
    private final SharedDeckService sharedDecks = mock(SharedDeckService.class);
    private final Semaphore permits = new Semaphore(1);
    private final ReviewerLinkImages images = new ReviewerLinkImages();

    @Test
    void eachSearchPageNamesItsOwnTitleAndCanonicalAddress() throws Exception {
        when(catalog.summary("philippine-history")).thenReturn(Optional.of(HISTORY));
        when(catalog.groups()).thenReturn(
            List.of(
                new ReviewerGroup("Start here", List.of(HISTORY.summary())),
                new ReviewerGroup("Practical Math", List.of(BUDGET))));
        var filter = appFilter();

        var home = send(filter, "/");
        assertThat(home.getStatus()).isEqualTo(200);
        assertThat(home.getHeader("Cache-Control")).isEqualTo("no-cache");
        assertThat(home.getContentAsString()).contains(
            "<title>Revue test build</title>",
            "<link rel=\"canonical\" href=\"https://revuetayo.com/\" />",
            "<meta property=\"og:url\" content=\"https://revuetayo.com/\" />",
            "<main class=\"crawler-text\">\n<h1>Get that ‘I know this’ feeling.</h1>",
            "<p><a href=\"/sets\">Start studying</a></p>",
            "<li><p>See what’s due today.</p><p>Revue brings each card back on time.</p></li>",
            "<h2>Walk into class holding Aces.</h2>\n<p>Ace: a card likely to stick for a month or more.</p>",
            "<p><a href=\"/how-it-works\">How it works</a></p>",
            "<p><a href=\"/join\">Create account</a></p>");

        var setList = send(filter, "/sets");
        assertThat(setList.getContentAsString())
            .contains(
                "<title>Reviewers · Revue</title>",
                "<link rel=\"canonical\" href=\"https://revuetayo.com/sets\" />",
                "<meta property=\"og:image\" content=\"https://revuetayo.com/icons/revue-share-4.jpg\" />",
                "<meta property=\"og:image:alt\" content=\"Revue. Try 5 cards. No account needed.\" />")
            .contains("<main class=\"crawler-text\">", """
                <h2>Start here</h2>
                <ul>
                <li><a href="/sets/philippine-history">Philippine History</a>\
                <p>Five moments every Filipino student meets in class.</p></li>
                </ul>
                <h2>Practical Math</h2>
                <ul>
                <li><a href="/sets/kasya-ba">Kasya Ba?</a>""")
            .doesNotContain("Revue test build");

        var preview = send(filter, "/sets/philippine-history");
        assertThat(preview.getStatus()).isEqualTo(200);
        assertThat(preview.getHeader("X-Robots-Tag")).isNull();
        assertThat(preview.getContentAsString()).containsOnlyOnce("<title>")
            .contains(
                "<title>Philippine History · Revue</title>",
                "<meta name=\"description\" content=\"Five moments every Filipino student meets in class.\" />",
                "<meta property=\"og:title\" content=\"Philippine History\" />",
                "<meta property=\"og:image\" content=\"https://revuetayo.com/api/v1/public-sets/philippine-history"
                    + "/link-image/" + images.version(TEASER) + ".jpg\" />",
                "<meta property=\"og:image:width\" content=\"1200\" />",
                "<meta property=\"og:image:height\" content=\"630\" />",
                "<meta property=\"og:image:alt\" content=\"Who wrote Noli Me Tangere?\" />",
                "<link rel=\"canonical\" href=\"https://revuetayo.com/sets/philippine-history\" />",
                "name=\"revue:reviewer\"",
                "<main class=\"crawler-text\">\n<h1>Philippine History</h1>",
                "<p>History · 5 cards · Published by Revue</p>",
                "<h2>Sample question</h2>\n<p>Who led the Battle of Mactan?</p>",
                "<a href=\"/sets/philippine-history/try\">Try 5 cards</a>",
                "<a href=\"/sets\">All reviewers</a>");
    }

    @Test
    void sharedDecksGetTheirLinkPreviewWithoutTheTestAndStayOutOfSearch() throws Exception {
        var card = new LinkedDeck.Card("1", "Powerhouse of the cell?", "Mitochondria", null, null);
        var midterm = new SharedDeckPage.NextTest(LocalDate.of(2027, 1, 12), "EXAM", 13);
        var deck = new SharedDeckPage(
            "k7m2qx9a",
            "Cell <Bio>",
            "mika_bio2a",
            48,
            midterm,
            Collections.nCopies(5, card));
        when(sharedDecks.page("k7m2qx9a")).thenReturn(Optional.of(deck));
        when(sharedDecks.page("zzzzzzzz")).thenReturn(Optional.empty());

        var page = send(appFilter(), "/s/k7m2qx9a");

        assertThat(page.getStatus()).isEqualTo(200);
        assertThat(page.getHeader("X-Robots-Tag")).isEqualTo("noindex");
        assertThat(page.getHeader("Cache-Control")).isEqualTo("no-store");
        assertThat(page.getHeader("Link")).isNull();
        assertThat(page.getContentAsString()).containsOnlyOnce("<title>")
            .contains(
                "<title>Cell &lt;Bio&gt; · Revue</title>",
                "<meta property=\"og:title\" content=\"Cell &lt;Bio&gt;\" />",
                "<meta property=\"og:description\" "
                    + "content=\"48 cards from mika_bio2a. Try 5 free, no account needed.\" />",
                "<meta property=\"og:image\" content=\"https://revuetayo.com/icons/revue-share-4.jpg\" />",
                "name=\"revue:shared-deck\"")
            .doesNotContain("canonical");

        var off = send(appFilter(), "/s/zzzzzzzz");
        assertThat(off.getStatus()).isEqualTo(404);
        assertThat(off.getHeader("X-Robots-Tag")).isEqualTo("noindex");
        verifyNoInteractions(catalog);
    }

    @Test
    void howItWorksHasItsOwnLinkPreviewButStaysOutOfSearch() throws Exception {
        for (String path : new String[] {"/how-it-works", "/how-it-works/"}) {
            var response = send(appFilter(), path);

            assertThat(response.getStatus()).isEqualTo(200);
            assertThat(response.getHeader("X-Robots-Tag")).isEqualTo("noindex");
            assertThat(response.getHeader("Cache-Control")).isEqualTo("no-cache");
            assertThat(response.getContentAsString()).containsOnlyOnce("property=\"og:image\"")
                .contains(
                    "<title>Revue</title>",
                    "<meta property=\"og:title\" content=\"Revue · How rare can you go?\" />",
                    "content=\"Remember what you study, and it turns into cards like these.\"",
                    "<meta property=\"og:image\" content=\"https://revuetayo.com/icons/revue-share-how-it-works-1.jpg\" />",
                    "id=\"root\"")
                .doesNotContain("revue-share-4", "rel=\"canonical\"", "og:url", "crawler-text");
        }
        verifyNoInteractions(catalog);
    }

    @Test
    void singleReviewerGroupNeedsNoTitleForCrawlers() throws Exception {
        when(catalog.groups()).thenReturn(List.of(new ReviewerGroup("Practical Math", List.of(BUDGET))));

        assertThat(send(appFilter(), "/sets").getContentAsString()).contains("<a href=\"/sets/kasya-ba\">Kasya Ba?</a>")
            .doesNotContain("<h2>");
    }

    @Test
    void anEmptyReviewerListPromisesCrawlersNothing() throws Exception {
        when(catalog.groups()).thenReturn(List.of());

        assertThat(send(appFilter(), "/sets").getContentAsString()).contains("<title>Reviewers · Revue</title>")
            .doesNotContain("crawler-text");
    }

    @Test
    void shortLinksCarryTheirSetMetadataAndNameThePreviewAsCanonical() throws Exception {
        when(catalog.summaryByShareCode("6")).thenReturn(Optional.of(HISTORY));

        var response = send(appFilter(), "/s/6");

        assertThat(response.getStatus()).isEqualTo(200);
        assertThat(response.getHeader("X-Robots-Tag")).isNull();
        assertThat(response.getHeader("Link"))
            .isEqualTo("<https://revuetayo.com/sets/philippine-history>; rel=\"canonical\"");
        assertThat(response.getContentAsString()).contains("<title>Philippine History · Revue</title>")
            .containsOnlyOnce("property=\"og:image\"")
            .contains("/api/v1/public-sets/philippine-history/link-image/" + images.version(TEASER) + ".jpg")
            .doesNotContain("rel=\"canonical\"", "og:url");
    }

    @Test
    void unpublishedSetKeysAnswerNotFoundWithTheApp() throws Exception {
        when(catalog.summary("no-such-set")).thenReturn(Optional.empty());

        var response = send(appFilter(), "/sets/no-such-set");

        assertThat(response.getStatus()).isEqualTo(404);
        assertThat(response.getHeader("X-Robots-Tag")).isEqualTo("noindex");
        assertThat(response.getContentAsString()).contains("<title>Revue test build</title>", "id=\"root\"")
            .doesNotContain("rel=\"canonical\"", "crawler-text");
    }

    @Test
    void anUnreadableCatalogAsksCrawlersToRetryWithoutDroppingThePage() throws Exception {
        when(catalog.summaryByShareCode("8")).thenThrow(
            new CannotGetJdbcConnectionException(
                "Failed to obtain JDBC Connection",
                new SQLTransientConnectionException("Connection is not available")));
        var filter = appFilter();

        final var databaseAsleep = send(filter, "/s/8");
        assertThat(permits.tryAcquire()).isTrue();
        final var catalogBusy = send(filter, "/sets/philippine-history");
        var setListWhileBusy = send(filter, "/sets");
        permits.release();

        assertThat(setListWhileBusy.getStatus()).isEqualTo(200);
        assertThat(setListWhileBusy.getContentAsString()).contains("<title>Reviewers · Revue</title>")
            .doesNotContain("crawler-text");

        for (var response : new MockHttpServletResponse[] {databaseAsleep, catalogBusy}) {
            assertThat(response.getStatus()).isEqualTo(503);
            assertThat(response.getHeader("Retry-After")).isEqualTo("1");
            assertThat(response.getHeader("X-Robots-Tag")).isNull();
            assertThat(response.getContentAsString()).contains("id=\"root\"").doesNotContain("crawler-text");
        }
        assertThat(permits.availablePermits()).isEqualTo(1);
    }

    @Test
    void retiredSharePathAndStaticPageCannotServeReviewerMetadata() throws Exception {
        var json = new JsonMapper();
        var routes = new BrowserRoutes(json, new ByteArrayResource("""
            {"publicPages":{
              "home":"/",
              "howItWorks":"/how-it-works",
              "join":"/join",
              "sets":"/sets",
              "sharedSet":"/share/:shareCode",
              "setPreview":"/sets/:setKey",
              "about":"/sets/about"
            }}
            """.getBytes(StandardCharsets.UTF_8)));
        var filter = new SearchPageFilter(catalog, sharedDecks, images, permits, json, routes, SITE);

        for (String path : new String[] {"/s/8", "/sets/about", "/sets/philippine-history/"}) {
            var chain = new MockFilterChain();
            var request = new MockHttpServletRequest("GET", path);
            var response = new MockHttpServletResponse();

            filter.doFilter(request, response, chain);

            assertThat(chain.getRequest()).as(path).isSameAs(request);
            assertThat(response.getContentAsByteArray()).as(path).isEmpty();
        }
        verifyNoInteractions(catalog);
    }

    private SearchPageFilter appFilter() throws Exception {
        var json = new JsonMapper();
        var routes = new BrowserRoutes(json, new ClassPathResource("navigation/browser-routes.json"));
        return new SearchPageFilter(catalog, sharedDecks, images, permits, json, routes, SITE);
    }

    private static MockHttpServletResponse send(SearchPageFilter filter, String path) throws Exception {
        var request = new MockHttpServletRequest("GET", path);
        request.addHeader("Accept-Encoding", "identity");
        var response = new MockHttpServletResponse();
        filter.doFilter(request, response, new MockFilterChain());
        return response;
    }
}
