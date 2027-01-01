package com.revue;

import com.revue.content.application.LinkedDecks;
import com.revue.identity.application.AccountProblem;
import com.revue.identity.application.AccountService;
import com.revue.identity.application.AccountStudyDates;
import com.revue.identity.application.LoginCommit;
import com.revue.identity.application.MaintainerEmails;
import com.revue.identity.application.SharedDecks;
import com.revue.identity.application.StudyDataErasure;
import com.revue.identity.application.VisitorNetwork;
import com.revue.reviews.application.GuestNetwork;
import com.revue.reviews.application.LearnerAccess;
import com.revue.reviews.application.LearnerStudyData;
import com.revue.reviews.application.LibraryProblem;
import com.revue.reviews.application.MaintainerMail;
import com.revue.reviews.application.ReviewService;
import com.revue.reviews.application.SharedDeckVisitors;
import com.revue.reviews.application.StudyDates;
import com.revue.reviews.domain.MemoryModel;
import com.revue.reviews.infrastructure.RatingWarmUp;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnBooleanProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionOperations;

/** Connects the ports that identity, reviews and content use to reach each other. */
@Configuration(proxyBeanMethods = false)
public class LibraryConfiguration {
    private static final long NEW_ACCOUNT_CREDENTIAL_VERSION = 0;

    @Bean
    StudyDates studyDates(AccountStudyDates dates) {
        return dates::recordStudyDay;
    }

    @Bean
    StudyDataErasure studyDataErasure(LearnerStudyData studyData) {
        return studyData::erase;
    }

    @Bean
    SharedDeckVisitors sharedDeckVisitors(LinkedDecks decks) {
        return decks::ownerChanged;
    }

    @Bean
    SharedDecks sharedDecks(LinkedDecks decks) {
        return decks::ownerChanged;
    }

    /** Guests whose address can't be read count as one person, so they can't turn a link off by themselves. */
    @Bean
    GuestNetwork guestNetwork(VisitorNetwork networks) {
        return deckId -> networks.nameIn("deck " + deckId).orElse("unknown");
    }

    @Bean
    MaintainerMail maintainerMail(MaintainerEmails emails) {
        return new MaintainerMail() {
            @Override
            public boolean available() {
                return emails.canSend();
            }

            @Override
            public boolean send(String subject, List<Item> items, String closing) {
                var parts = items.stream()
                    .map(item -> new MaintainerEmails.Part(item.title(), item.text(), item.buttonText(), item.path()))
                    .toList();
                return emails.sendToMaintainer(subject, parts, closing);
            }
        };
    }

    @Bean
    LearnerAccess learnerAccess(HttpServletRequest request, LoginCommit login) {
        return new LearnerAccess() {
            @Override
            public UUID current() {
                return account().identity().accountId();
            }

            @Override
            public UUID lockCurrent() {
                var identity = account().identity();
                try {
                    return login.confirm(identity.accountId(), identity.credentialVersion()).accountId();
                } catch (AccountProblem _) {
                    throw new LibraryProblem(LibraryProblem.Kind.UNAUTHENTICATED);
                }
            }

            private AccountService.EligibleAccount account() {
                Object checked = request.getAttribute(AccountService.EligibleAccount.REQUEST_ATTRIBUTE);
                if (checked instanceof AccountService.EligibleAccount account) {
                    return account;
                }
                throw new LibraryProblem(LibraryProblem.Kind.UNAUTHENTICATED);
            }
        };
    }

    @Bean
    @ConditionalOnBooleanProperty(name = "revue.rating.warm-up", matchIfMissing = true)
    RatingWarmUp ratingWarmUp(
        LoginCommit login,
        ReviewService reviews,
        MemoryModel memoryModel,
        JdbcTemplate jdbc,
        TransactionOperations transactions) {
        return new RatingWarmUp(
            learner -> login.confirm(learner, NEW_ACCOUNT_CREDENTIAL_VERSION).accountId(),
            reviews,
            memoryModel,
            jdbc,
            transactions);
    }
}
