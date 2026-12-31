package com.revue.content.presentation;

import com.revue.content.application.LinkTeaser;
import com.revue.content.application.LinkedDeck;
import com.revue.content.application.PublicSetService;
import com.revue.content.application.PublicSetSummary;
import com.revue.content.application.ReviewerGroup;
import com.revue.content.application.SharedDeckPage;
import com.revue.content.application.SharedDeckService;
import com.revue.shared.presentation.AcceptedEncodings;
import com.revue.shared.presentation.BrowserRoutes;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.Semaphore;
import java.util.function.Supplier;
import java.util.regex.Pattern;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnResource;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.json.JsonMapper;

/**
 * Sends the pages search engines may index with their own title, description and canonical URL in the first HTML
 * response: the home page, the set list and each set's preview. Short reviewer links get their set's metadata too,
 * because messaging crawlers read link previews without running JavaScript, and name the set's preview as the address
 * to index, so links shared in chats and posts count toward it. They name it in a header, because Chrome on Android
 * shares the address in a page's canonical link tag instead of the page's own.
 *
 * <p>How it works stays out of search, but gets its own link preview here for the same crawlers.
 *
 * <p>A student's shared deck uses the same short links. It gets a link preview with the site's picture and stays out of
 * search.
 *
 * <p>A set page answers 404 when no active set has that key or share code, and 503 when the catalog can't be read right
 * now, so search engines drop a retired set but keep a live one. Both answers still carry the app, which shows the
 * unavailable set or reads the catalog again.
 */
@Component
@ConditionalOnResource(resources = "classpath:/" + SearchPageFilter.TEMPLATE)
@Order(Ordered.LOWEST_PRECEDENCE - 2)
class SearchPageFilter extends OncePerRequestFilter {
    static final String TEMPLATE = "templates/app.html";
    private static final Pattern IDENTIFIER = Pattern.compile("[a-z0-9]++(?:-[a-z0-9]++)*+");
    private static final String APP_TITLE = "Revue";
    private static final String TITLE_SUFFIX = " · " + APP_TITLE;
    private static final String SET_LIST_TITLE = CrawlerText.SET_LIST_HEADING + TITLE_SUFFIX;
    private static final String SET_LIST_DESCRIPTION = "Free reviewers you can try in a five-card practice session. "
        + "No account needed.";
    private static final String ROBOTS = "X-Robots-Tag";
    private static final String KEPT_OUT_OF_SEARCH = "noindex";
    private static final String NO_CACHE = "no-cache";
    private static final String NO_STORE = "no-store";
    private static final String CATALOG_RETRY_SECONDS = "1";
    private static final String SET_KEY = "setKey";
    private static final String SITE_SHARE_IMAGE = "/icons/revue-share-4.jpg";
    private static final String SITE_SHARE_IMAGE_ALT = "Revue. Try 5 cards. No account needed.";
    private static final String HOW_IT_WORKS_SHARE_TITLE = "Revue · How rare can you go?";
    private static final String HOW_IT_WORKS_TEXT = "Remember what you study, and it turns into cards like these.";
    private static final String HOW_IT_WORKS_SHARE_IMAGE = "/icons/revue-share-how-it-works-1.jpg";
    private static final String HOW_IT_WORKS_SHARE_IMAGE_ALT = "Revue. Cards you can’t buy. A hand of five Ace cards.";

    private final PublicSetService publicSets;
    private final SharedDeckService sharedDecks;
    private final ReviewerLinkImages linkImages;
    private final Semaphore publicCatalogPermits;
    private final JsonMapper json;
    private final BrowserRoutes routes;
    private final String siteUrl;
    private final PageMetadata.ShareImage siteShareImage;
    private final PageDocument document;
    private final Page homePage;
    private final Page howItWorksPage;
    private final String setListMetadata;
    private final Page missingSetPage;
    private final Page unavailableSetPage;

    SearchPageFilter(
        PublicSetService publicSets,
        SharedDeckService sharedDecks,
        ReviewerLinkImages linkImages,
        Semaphore publicCatalogPermits,
        JsonMapper json,
        BrowserRoutes routes,
        @Value("${revue.site-url}") String siteUrl) throws IOException {
        this.publicSets = publicSets;
        this.sharedDecks = sharedDecks;
        this.linkImages = linkImages;
        this.publicCatalogPermits = publicCatalogPermits;
        this.json = json;
        this.routes = routes;
        this.siteUrl = siteUrl;
        siteShareImage = new PageMetadata.ShareImage(siteUrl + SITE_SHARE_IMAGE, SITE_SHARE_IMAGE_ALT);
        document = new PageDocument(new ClassPathResource(TEMPLATE).getContentAsString(StandardCharsets.UTF_8));

        var appOnly = document.render(document.defaultMetadata(), "");
        String homeMetadata = document.defaultMetadata() + PageMetadata.canonicalTags(canonicalUrl("home"));
        setListMetadata = new PageMetadata(
            SET_LIST_TITLE,
            SET_LIST_DESCRIPTION,
            SET_LIST_TITLE,
            SET_LIST_DESCRIPTION,
            siteShareImage,
            canonicalUrl("sets")).toHtml();
        String homeText = CrawlerText
            .home(routes.path("sets", Map.of()), routes.path("howItWorks", Map.of()), routes.path("join", Map.of()));
        // The app page names the current asset files, so browsers must fetch it again on each visit.
        homePage = new Page(
            HttpServletResponse.SC_OK,
            Map.of(HttpHeaders.CACHE_CONTROL, NO_CACHE),
            document.render(homeMetadata, homeText));
        missingSetPage = new Page(
            HttpServletResponse.SC_NOT_FOUND,
            Map.of(HttpHeaders.CACHE_CONTROL, NO_STORE, ROBOTS, KEPT_OUT_OF_SEARCH),
            appOnly);
        unavailableSetPage = new Page(
            HttpServletResponse.SC_SERVICE_UNAVAILABLE,
            Map.of(HttpHeaders.CACHE_CONTROL, NO_STORE, HttpHeaders.RETRY_AFTER, CATALOG_RETRY_SECONDS),
            appOnly);
        var howItWorksMetadata = new PageMetadata(
            APP_TITLE,
            HOW_IT_WORKS_TEXT,
            HOW_IT_WORKS_SHARE_TITLE,
            HOW_IT_WORKS_TEXT,
            new PageMetadata.ShareImage(siteUrl + HOW_IT_WORKS_SHARE_IMAGE, HOW_IT_WORKS_SHARE_IMAGE_ALT),
            null);
        howItWorksPage = new Page(
            HttpServletResponse.SC_OK,
            Map.of(HttpHeaders.CACHE_CONTROL, NO_CACHE, ROBOTS, KEPT_OUT_OF_SEARCH),
            document.render(howItWorksMetadata.toHtml(), ""));
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !HttpMethod.GET.matches(request.getMethod()) && !HttpMethod.HEAD.matches(request.getMethod());
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
        throws ServletException, IOException {
        String path = request.getRequestURI().substring(request.getContextPath().length());
        var page = routes.match(path).flatMap(route -> pageFor(route, path));
        if (page.isEmpty()) {
            chain.doFilter(request, response);
            return;
        }
        send(request, response, page.orElseThrow());
    }

    private Optional<Page> pageFor(BrowserRoutes.Match route, String path) {
        String canonicalPath = route.canonicalPath();
        if (path.equals(canonicalPath) || path.equals(canonicalPath + "/")) {
            if (route.id().equals("sharedSet")) {
                String code = route.parameters().getOrDefault("shareCode", "");
                return LinkedDeck.isCode(code) ? Optional.of(sharedDeckPage(code)) : setPage(route, true);
            }
            if (route.id().equals("howItWorks")) {
                return Optional.of(howItWorksPage);
            }
        }
        if (!path.equals(canonicalPath)) {
            return Optional.empty();
        }
        return switch (route.id()) {
            case "home" -> Optional.of(homePage);
            case "sets" -> Optional.of(setListPage());
            case "setPreview" -> setPage(route, false);
            default -> Optional.empty();
        };
    }

    private Page setListPage() {
        String crawlerText = tryReadCatalog(publicSets::groups).filter(groups -> !groups.isEmpty())
            .map(this::setListText)
            .orElse("");
        return new Page(
            HttpServletResponse.SC_OK,
            Map.of(HttpHeaders.CACHE_CONTROL, NO_CACHE),
            document.render(setListMetadata, crawlerText));
    }

    private String setListText(List<ReviewerGroup> groups) {
        return CrawlerText.setList(groups, set -> previewPath(set.setKey()));
    }

    private Optional<Page> setPage(BrowserRoutes.Match route, boolean shortLink) {
        String identifier = route.parameters().getOrDefault(shortLink ? "shareCode" : SET_KEY, "");
        if (!IDENTIFIER.matcher(identifier).matches()) {
            return Optional.empty();
        }
        return Optional.of(switch (findReviewer(shortLink, identifier)) {
            case Lookup.Found(var preview) when shortLink -> shortLinkPage(preview);
            case Lookup.Found(var preview) -> previewPage(preview);
            case Lookup.Missing _ -> missingSetPage;
            case Lookup.Unavailable _ -> unavailableSetPage;
        });
    }

    private Page sharedDeckPage(String code) {
        return tryReadCatalog(() -> sharedDecks.page(code))
            .map(found -> found.map(this::sharedDeckPage).orElse(missingSetPage))
            .orElse(unavailableSetPage);
    }

    private Page sharedDeckPage(SharedDeckPage deck) {
        var metadata = new PageMetadata(
            deck.title() + TITLE_SUFFIX,
            deck.previewText(),
            deck.title(),
            deck.previewText(),
            siteShareImage,
            null);
        return new Page(
            HttpServletResponse.SC_OK,
            Map.of(HttpHeaders.CACHE_CONTROL, NO_STORE, ROBOTS, KEPT_OUT_OF_SEARCH),
            document.render(metadata.toHtml() + startupData("revue:shared-deck", deck), ""));
    }

    private Page previewPage(PublicSetSummary.Preview preview) {
        return new Page(
            HttpServletResponse.SC_OK,
            Map.of(HttpHeaders.CACHE_CONTROL, NO_STORE),
            reviewerDocument(preview, previewUrl(preview)));
    }

    private Page shortLinkPage(PublicSetSummary.Preview preview) {
        return new Page(
            HttpServletResponse.SC_OK,
            Map.of(
                HttpHeaders.CACHE_CONTROL,
                NO_STORE,
                HttpHeaders.LINK,
                "<" + previewUrl(preview) + ">; rel=\"canonical\""),
            reviewerDocument(preview, null));
    }

    private PageDocument.Body reviewerDocument(PublicSetSummary.Preview preview, @Nullable String canonicalUrl) {
        var set = preview.summary();
        var metadata = new PageMetadata(
            set.title() + TITLE_SUFFIX,
            set.description(),
            set.title(),
            set.description(),
            shareImage(preview.linkTeaser()),
            canonicalUrl);
        String startupData = startupData("revue:reviewer", PublicSetPreviewResponse.from(preview));
        String trialPath = set.trialAvailable() ? routes.path("trial", Map.of(SET_KEY, set.setKey())) : null;
        String crawlerText = CrawlerText.setPage(preview, trialPath, routes.path("sets", Map.of()));
        return document.render(metadata.toHtml() + startupData, crawlerText);
    }

    private String startupData(String name, Object data) {
        return "<meta name=\"" + name + "\" content=\"" + PageMetadata.escape(json.writeValueAsString(data))
            + "\" />\n";
    }

    private Lookup findReviewer(boolean shortLink, String identifier) {
        var read = tryReadCatalog(
            () -> shortLink ? publicSets.summaryByShareCode(identifier) : publicSets.summary(identifier));
        if (read.isEmpty()) {
            return new Lookup.Unavailable();
        }
        return read.orElseThrow().<Lookup>map(Lookup.Found::new).orElseGet(Lookup.Missing::new);
    }

    private <T> Optional<T> tryReadCatalog(Supplier<T> read) {
        return PublicCatalogRead.attempt(publicCatalogPermits, read);
    }

    private PageMetadata.ShareImage shareImage(LinkTeaser teaser) {
        return new PageMetadata.ShareImage(siteUrl + linkImages.path(teaser), teaser.question());
    }

    private String previewUrl(PublicSetSummary.Preview preview) {
        return siteUrl + previewPath(preview.summary().setKey());
    }

    private String previewPath(String setKey) {
        return routes.path("setPreview", Map.of(SET_KEY, setKey));
    }

    private String canonicalUrl(String routeId) {
        return siteUrl + routes.path(routeId, Map.of());
    }

    private static void send(HttpServletRequest request, HttpServletResponse response, Page page) throws IOException {
        page.headers().forEach(response::setHeader);
        response.addHeader(HttpHeaders.VARY, HttpHeaders.ACCEPT_ENCODING);
        var codings = AcceptedEncodings.from(request).preferred(List.of("gzip", "identity"));
        if (codings.isEmpty()) {
            response.setStatus(HttpServletResponse.SC_NOT_ACCEPTABLE);
            return;
        }
        boolean gzip = codings.getFirst().equals("gzip");
        byte[] body = gzip ? page.body().gzip() : page.body().plain();
        response.setStatus(page.status());
        response.setContentType("text/html;charset=UTF-8");
        response.setContentLength(body.length);
        if (gzip) {
            response.setHeader(HttpHeaders.CONTENT_ENCODING, "gzip");
        }
        if (!HttpMethod.HEAD.matches(request.getMethod())) {
            response.getOutputStream().write(body);
        }
    }

    private record Page(int status, Map<String, String> headers, PageDocument.Body body) {
    }

    private sealed interface Lookup {
        record Found(PublicSetSummary.Preview preview) implements Lookup {
        }

        record Missing() implements Lookup {
        }

        record Unavailable() implements Lookup {
        }
    }
}
