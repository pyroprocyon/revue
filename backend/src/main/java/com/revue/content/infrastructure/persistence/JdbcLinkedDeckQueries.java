package com.revue.content.infrastructure.persistence;

import com.revue.content.application.LinkedDeck;
import com.revue.content.application.LinkedDeckQueries;
import com.revue.content.application.PublicSetService;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.IntStream;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** Reads another student's cards only through a link that is on. */
@Repository
class JdbcLinkedDeckQueries implements LinkedDeckQueries {
    private static final String LINKS_THAT_ARE_ON = """
        from deck_links l join decks d on d.id = l.deck_id join users u on u.id = d.owner_id
        """;
    private static final String IS_ON = """
        where l.turned_on and l.taken_down_at is null and d.deletion_id is null
            and u.deletion_request_id is null and u.suspended_at is null and u.username is not null
        """;
    // The page drops a test once its day has passed in Manila, so this may keep yesterday's.
    private static final String TESTS = """
        from exam_date_collections covered
        join exam_dates e on e.user_id = covered.user_id and e.id = covered.exam_id
        where covered.deck_id = d.id and l.shows_test and e.exam_date >= current_date - 1
        order by e.exam_date, e.exam_type = 'QUIZ', e.created_at, e.id
        """;
    private static final String DECKS = """
        select l.code, d.owner_id, d.title, u.username,
            (select count(*) from cards c where c.deck_id = d.id and c.retired_at is null) as card_count,
            first_cards.id as card_id, first_cards.question, first_cards.answer, first_cards.explanation,
            first_cards.memory_hook,
            array(select e.exam_date::text
        """ + TESTS + ") as test_dates, array(select e.exam_type " + TESTS + ") as test_types " + LINKS_THAT_ARE_ON
        + """
            left join lateral (
                select c.id, c.question, c.answer, c.explanation, c.memory_hook from cards c
                where c.deck_id = d.id and c.retired_at is null order by c.id limit :cards
            ) first_cards on true
            """ + IS_ON;
    private static final String CARD_ORDER = " order by l.deck_id, first_cards.id";
    private static final String LATEST = DECKS
        + " and l.deck_id in (select deck_id from deck_links order by updated_at desc, deck_id limit :decks)"
        + CARD_ORDER;
    private static final String OF_OWNER = DECKS + " and d.owner_id = :owner" + CARD_ORDER;
    private static final String BY_CODE = DECKS + " and l.code = :code" + CARD_ORDER;
    private static final String OWNERS = "select l.code, d.owner_id " + LINKS_THAT_ARE_ON + IS_ON;
    private final JdbcClient jdbc;

    JdbcLinkedDeckQueries(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public Map<String, UUID> ownersByCode() {
        return jdbc.sql(OWNERS).query(rows -> {
            Map<String, UUID> owners = new HashMap<>();
            while (rows.next()) {
                owners.put(rows.getString("code"), rows.getObject("owner_id", UUID.class));
            }
            return owners;
        });
    }

    @Override
    public List<LinkedDeck> latest(int limit) {
        return decks(LATEST, Map.of("decks", limit));
    }

    @Override
    public List<LinkedDeck> ofOwner(UUID owner) {
        return decks(OF_OWNER, Map.of("owner", owner));
    }

    @Override
    public Optional<LinkedDeck> byCode(String code) {
        return decks(BY_CODE, Map.of("code", code)).stream().findFirst();
    }

    private List<LinkedDeck> decks(String sql, Map<String, ?> scope) {
        return jdbc.sql(sql)
            .param("cards", PublicSetService.TRIAL_CARD_COUNT)
            .params(scope)
            .query(JdbcLinkedDeckQueries::readDecks);
    }

    private static List<LinkedDeck> readDecks(ResultSet rows) throws SQLException {
        Map<String, LinkedDeck> decks = new LinkedHashMap<>();
        Map<String, List<LinkedDeck.Card>> cards = new HashMap<>();
        while (rows.next()) {
            String code = rows.getString("code");
            if (!decks.containsKey(code)) {
                decks.put(code, readDeck(rows));
                cards.put(code, new ArrayList<>());
            }
            if (rows.getObject("card_id") != null) {
                var deckCards = cards.get(code);
                deckCards.add(readCard(rows, deckCards.size() + 1));
            }
        }
        return decks.values().stream().map(deck -> withCards(deck, cards.get(deck.code()))).toList();
    }

    private static LinkedDeck readDeck(ResultSet rows) throws SQLException {
        return new LinkedDeck(
            rows.getString("code"),
            rows.getObject("owner_id", UUID.class),
            rows.getString("title"),
            rows.getString("username"),
            rows.getLong("card_count"),
            List.of(),
            readTests(rows));
    }

    private static List<LinkedDeck.Test> readTests(ResultSet rows) throws SQLException {
        var dates = (String[]) rows.getArray("test_dates").getArray();
        var types = (String[]) rows.getArray("test_types").getArray();
        return IntStream.range(0, dates.length)
            .mapToObj(index -> new LinkedDeck.Test(LocalDate.parse(dates[index]), types[index]))
            .toList();
    }

    private static LinkedDeck.Card readCard(ResultSet rows, int place) throws SQLException {
        return new LinkedDeck.Card(
            Integer.toString(place),
            rows.getString("question"),
            rows.getString("answer"),
            rows.getString("explanation"),
            rows.getString("memory_hook"));
    }

    private static LinkedDeck withCards(LinkedDeck deck, List<LinkedDeck.Card> cards) {
        return new LinkedDeck(
            deck.code(),
            deck.owner(),
            deck.title(),
            deck.sharer(),
            deck.cardCount(),
            cards,
            deck.upcomingTests());
    }
}
