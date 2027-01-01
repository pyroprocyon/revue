package com.revue.content.application;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Optional;
import org.springframework.stereotype.Service;

/** Serves a student's shared deck and its trial to anyone with the link. */
@Service
public class SharedDeckService {
    private static final ZoneId MANILA = ZoneId.of("Asia/Manila");
    private final LinkedDecks decks;
    private final Clock clock;

    public SharedDeckService(LinkedDecks decks, Clock clock) {
        this.decks = decks;
        this.clock = clock;
    }

    public Optional<SharedDeckPage> page(String code) {
        return LinkedDeck.isCode(code) ? decks.deck(code).map(this::pageOf) : Optional.empty();
    }

    public boolean isBeingChecked(String code) {
        return LinkedDeck.isCode(code) && decks.isBeingChecked(code);
    }

    private SharedDeckPage pageOf(LinkedDeck deck) {
        LocalDate today = LocalDate.ofInstant(clock.instant(), MANILA);
        var nextTest = deck.nextTest(today)
            .map(
                test -> new SharedDeckPage.NextTest(
                    test.date(),
                    test.type(),
                    ChronoUnit.DAYS.between(today, test.date())))
            .orElse(null);
        boolean hasTrial = deck.firstCards().size() == PublicSetService.TRIAL_CARD_COUNT;
        return new SharedDeckPage(
            deck.code(),
            deck.title(),
            deck.sharer(),
            deck.cardCount(),
            nextTest,
            hasTrial ? deck.firstCards() : List.of());
    }
}
