package com.revue.content.application;

/**
 * The question a reviewer's link image shows. It comes from cards 2 to 5, because the first card is already the set
 * page's sample question and the trial's first card, and the trial answers the teaser. The set's ID picks the card,
 * so a link keeps the same image until those cards change. A set too small for a trial shows its title instead.
 */
public record LinkTeaser(String setKey, String question) {

    static LinkTeaser of(PublicSetQueries.Reviewer reviewer) {
        var set = reviewer.overview();
        var cards = reviewer.firstCards().cards();
        if (cards.size() < PublicSetService.TRIAL_CARD_COUNT) {
            return new LinkTeaser(set.setKey(), set.title());
        }
        var candidates = cards.subList(1, PublicSetService.TRIAL_CARD_COUNT);
        var picked = candidates.get(Math.floorMod(set.id(), candidates.size()));
        return new LinkTeaser(set.setKey(), picked.question());
    }
}
