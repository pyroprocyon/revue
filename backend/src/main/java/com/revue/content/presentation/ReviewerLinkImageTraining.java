package com.revue.content.presentation;

import com.revue.content.application.LinkTeaser;
import org.springframework.beans.factory.SmartInitializingSingleton;
import org.springframework.boot.autoconfigure.condition.ConditionalOnBooleanProperty;
import org.springframework.stereotype.Component;

/**
 * Draws one link image during the image build's training run. The ahead-of-time cache then holds the drawing classes,
 * which cut about 0.7 seconds from the first image after a restart on the 0.15 CPU instance, and the build fails when
 * the runtime image can't load the typeface.
 */
@Component
@ConditionalOnBooleanProperty("revue.link-image.training")
class ReviewerLinkImageTraining implements SmartInitializingSingleton {
    private final ReviewerLinkImages images;

    ReviewerLinkImageTraining(ReviewerLinkImages images) {
        this.images = images;
    }

    @Override
    public void afterSingletonsInstantiated() {
        if (images.jpeg(new LinkTeaser("training", "Bakit dalawa yung pangalan?")).isEmpty()) {
            throw new IllegalStateException("The training run couldn't draw a link image");
        }
    }
}
