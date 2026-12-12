package com.revue.content.application;

/**
 * The question a reviewer's link image shows. It comes from cards 2 to 5, because the trial starts on the first card
 * and the trial answers the teaser. The set's ID picks the card, so a link keeps the same image until those cards
 * change, and the set page's sample question uses the other three. A set too small for a trial shows its title instead.
 */
public record LinkTeaser(String setKey, String question) {

    static LinkTeaser of(PublicSetQueries.Reviewer reviewer) {
        var set = reviewer.overview();
        var cards = reviewer.firstCards().cards();
        if (cards.size() < PublicSetService.TRIAL_CARD_COUNT) {
            return new LinkTeaser(set.setKey(), set.title());
        }
        return new LinkTeaser(set.setKey(), cards.get(cardIndex(set.id())).question());
    }

    /** The position, counted from 0, of the card the link image shows for a set with enough cards for a trial. */
    public static int cardIndex(long setId) {
        return 1 + Math.floorMod(setId, PublicSetService.TRIAL_CARD_COUNT - 1);
    }
}
