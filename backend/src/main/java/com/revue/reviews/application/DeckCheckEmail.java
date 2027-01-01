package com.revue.reviews.application;

import com.revue.reviews.application.DeckCheckStore.LinkState;
import com.revue.reviews.application.DeckCheckStore.WaitingDeck;
import com.revue.reviews.domain.ReportReason;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import org.springframework.stereotype.Service;

/** Emails the maintainer the shared decks that need a check, at most once a day in the Philippines. */
@Service
public class DeckCheckEmail {
    static final Duration LINK_LIFETIME = Duration.ofDays(14);
    private static final int MOST_DECKS = 20;
    private static final int DAYS_REMEMBERED = 7;
    private static final ZoneId MANILA = ZoneId.of("Asia/Manila");
    private static final String CLOSING = "Each link works for 14 days. Anyone who has it can turn these decks on and "
        + "off, so don’t forward this email. Revue sends it at most once a day.";
    private final DeckCheckStore store;
    private final MaintainerMail mail;
    private final Clock clock;

    public DeckCheckEmail(DeckCheckStore store, MaintainerMail mail, Clock clock) {
        this.store = store;
        this.mail = mail;
        this.clock = clock;
    }

    /** Saves each step by itself, because no transaction may stay open while the email service answers. */
    public void sendIfDue() {
        Instant now = clock.instant();
        LocalDate today = LocalDate.ofInstant(now, MANILA);
        store.forgetOld(now, today.minusDays(DAYS_REMEMBERED));
        if (!mail.available()) {
            return;
        }
        List<WaitingDeck> decks = decksToCheck();
        if (decks.isEmpty() || !store.claimEmail(today)) {
            return;
        }
        boolean sent = false;
        try {
            sent = mail.send(subject(decks.size()), decks.stream().map(deck -> item(deck, now)).toList(), CLOSING);
        } finally {
            if (!sent) {
                store.releaseEmail(today);
            }
        }
    }

    private List<WaitingDeck> decksToCheck() {
        List<WaitingDeck> waiting = store.waitingDecks(MOST_DECKS);
        var decks = new ArrayList<>(waiting);
        decks.addAll(store.originalsOf(waiting.stream().map(WaitingDeck::id).toList()));
        return decks;
    }

    private MaintainerMail.Item item(WaitingDeck deck, Instant now) {
        String secret = CheckSecret.create();
        store.saveSecret(CheckSecret.hash(secret), deck.id(), now.plus(LINK_LIFETIME));
        return new MaintainerMail.Item(
            deck.title(),
            "From " + deck.sharer() + ". " + why(deck),
            "Check this deck",
            "/check-deck#" + secret);
    }

    private static String subject(int decks) {
        return decks == 1 ? "Check 1 shared deck" : "Check " + decks + " shared decks";
    }

    private static String why(WaitingDeck deck) {
        String people = deck.people() == 1 ? "One person" : deck.people() + " people";
        if (deck.link() == LinkState.PAUSED) {
            return people + " reported it, so its link is off until you check it.";
        }
        String link = deck.link() == LinkState.ON
            ? "Its link is still on."
            : "Its link is off, but saved copies are on.";
        if (deck.mainReason() != null) {
            String reported = deck.people() == 1 ? " reported that " : " reported it, for example because ";
            return people + reported + claim(deck.mainReason()) + ". " + link;
        }
        if (deck.savedBy() >= DeckCheckStore.FIRST_COPIES_TO_CHECK) {
            return deck.savedBy() + " students saved it. " + link;
        }
        return "Another deck in this email was copied from it. " + link;
    }

    private static String claim(ReportReason reason) {
        return switch (reason) {
            case INSULTS -> "it insults or exposes someone";
            case HARMFUL -> "it is sexual, violent or hateful";
            case FAKE -> "it is fake news or a scam";
            case NOT_THEIRS -> "it isn’t theirs to share";
            case WRONG_ANSWERS -> "it has wrong answers";
        };
    }
}
