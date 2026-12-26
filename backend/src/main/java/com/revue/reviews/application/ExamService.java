package com.revue.reviews.application;

import com.revue.reviews.application.ExamStore.CoveredCard;
import com.revue.reviews.application.ExamStore.Exam;
import com.revue.reviews.application.ExamStore.ExamField;
import com.revue.reviews.application.ExamStore.ExamResult;
import com.revue.reviews.application.ExamStore.Forecast;
import com.revue.reviews.application.ExamStore.SavedExam;
import com.revue.reviews.application.ExamStore.WaitingCards;
import com.revue.reviews.domain.DailyReviewScheduler;
import com.revue.reviews.domain.ExamFeel;
import com.revue.reviews.domain.ExamName;
import com.revue.reviews.domain.ExamScore;
import com.revue.reviews.domain.ExamType;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.OptionalDouble;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** A learner's dated exams on Manila calendar days. Changes run under the learner's lock, like deck changes. */
@Service
public class ExamService {
    public static final int MAX_EXAMS_PER_LEARNER = 100;
    private static final int MAX_COVERED = DeckService.MAX_DECKS_PER_LEARNER
        + LibraryService.MAX_SAVED_SETS_PER_LEARNER;
    private static final int DAYS_THAT_SHOW_STUDY_DONE = 1;
    /** At the limit the newest forecast is replaced, so the first ones and the current one always stay. */
    private static final int MAX_FORECASTS_PER_EXAM = 20;
    private static final int DAYS_THAT_ASK = 7;
    private static final int DAYS_UNTIL_SCORE_IS_ASKED_AGAIN = 2;
    private static final Set<ExamField> FORECAST_FIELDS = Set.of(ExamField.DATE, ExamField.DECKS);
    private final LearnerAccess learners;
    private final ExamStore store;
    private final DeckStore decks;
    private final LibraryStore library;
    private final DailyReviewScheduler scheduler;
    private final Clock clock;

    public ExamService(
        LearnerAccess learners,
        ExamStore store,
        DeckStore decks,
        LibraryStore library,
        DailyReviewScheduler scheduler,
        Clock clock) {
        this.learners = learners;
        this.store = store;
        this.decks = decks;
        this.library = library;
        this.scheduler = scheduler;
        this.clock = clock;
    }

    /** An exam as the learner entered it, before it is checked. */
    public record ExamDraft(
        @Nullable String name,
        @Nullable LocalDate date,
        @Nullable ExamType type,
        @Nullable List<@Nullable String> covers) {
    }

    /** A feeling, a score with its total and kind, or both. What is absent keeps its saved value. */
    public record ResultDraft(
        @Nullable ExamFeel feel,
        @Nullable BigDecimal score,
        @Nullable BigDecimal total,
        ExamScore.@Nullable Kind scoreKind) {
    }

    /** The decks and saved reviewers to pause after an exam, by topic ID. An empty list keeps them all. */
    public record PauseDraft(@Nullable List<@Nullable String> decks) {
    }

    /**
     * How a past exam went. {@code savedOn} is the Manila day the answer last changed. {@code studyDays} counts the
     * days with a scheduled review of the exam's own cards, and is present only on {@code savedOn}.
     */
    public record DatedResult(
        ExamFeel feel,
        @Nullable BigDecimal score,
        @Nullable BigDecimal total,
        ExamScore.@Nullable Kind scoreKind,
        LocalDate savedOn,
        @Nullable Long studyDays) {
    }

    /**
     * A saved exam with the Manila days until it. The count is negative once the exam has passed. {@code askAfter} is
     * the first day Today may ask about it again. {@code pauseAnswered} is true once the learner chose which of its
     * decks to pause, or kept them all.
     */
    public record DatedExam(
        UUID id,
        String name,
        LocalDate date,
        ExamType type,
        long daysLeft,
        List<String> covers,
        @Nullable DatedResult result,
        @Nullable LocalDate askAfter,
        boolean pauseAnswered) {
    }

    /** Unstarted cards waiting for the exam, and how many new cards can start before it. */
    public record NewCards(long waiting, long startable, int dailyLimit) {
    }

    /**
     * What Today says about every exam on the nearest exam day together. New cards are absent on exam day, when none
     * can start before it, and otherwise also count later exams within the exam-first window, whose cards need the
     * same allowance. Study done is present only the day before and on exam day.
     */
    public record NearestExamDay(LocalDate date, @Nullable NewCards newCards, ExamStore.@Nullable StudyDone studyDone) {
    }

    /** The nearest exam day that new cards can still start before, with that day's own cards. */
    public record NextStartDay(LocalDate date, NewCards newCards) {
    }

    /**
     * The learner's exams, earliest first, with everything the exam form can cover. A new date runs from {@code today}
     * through {@code latestDate}.
     */
    public record Exams(
        LocalDate today,
        LocalDate latestDate,
        List<DatedExam> exams,
        List<ExamStore.Choice> choices,
        @Nullable NearestExamDay nearest,
        @Nullable NextStartDay nextStartDay) {
    }

    public Exams exams() {
        return read(learners.current(), today());
    }

    /**
     * Creates the exam or replaces it, so an exact retry leaves one exam. A past exam keeps its decks, because its
     * Keepers and Aces are counted from them. Its date can move until it has a result, because tests get postponed.
     */
    @Transactional
    public Exams save(UUID id, ExamDraft draft) {
        String name = checkedName(draft.name());
        List<String> covers = checkedDecks(draft.covers());
        if (draft.type() == null || draft.date() == null) {
            throw new ExamProblem(ExamProblem.Kind.INVALID_EXAM);
        }
        var exam = new Exam(id, name, draft.date(), draft.type(), covers);
        UUID learner = learners.lockCurrent();
        Instant now = clock.instant();
        LocalDate today = DailyReviewScheduler.studyDate(now);
        List<SavedExam> saved = store.exams(learner);
        Optional<SavedExam> previous = withId(saved, id);
        Optional<SavedExam> past = previous.filter(other -> other.exam().date().isBefore(today));
        if (past.filter(other -> changesWhatIsOver(other, exam)).isPresent()) {
            throw new ExamProblem(ExamProblem.Kind.EXAM_CHANGED);
        }
        if (past.isEmpty() && covers.isEmpty()) {
            throw new ExamProblem(ExamProblem.Kind.INVALID_EXAM);
        }
        boolean keepsDate = previous.map(other -> other.exam().date()).filter(exam.date()::equals).isPresent();
        if (!keepsDate && (exam.date().isBefore(today) || exam.date().isAfter(latestDate(today)))) {
            throw new ExamProblem(ExamProblem.Kind.INVALID_DATE);
        }
        if (previous.isEmpty() && saved.size() >= MAX_EXAMS_PER_LEARNER) {
            throw new ExamProblem(ExamProblem.Kind.EXAM_LIMIT);
        }
        store.save(learner, exam, previous);
        boolean needsForecast = previous.isEmpty()
            || !Collections.disjoint(exam.changesFrom(previous.get().exam()), FORECAST_FIELDS);
        if (needsForecast) {
            store.addForecast(learner, id, forecast(learner, exam, now), MAX_FORECASTS_PER_EXAM);
        }
        return read(learner, today);
    }

    private static boolean changesWhatIsOver(SavedExam past, Exam exam) {
        Set<ExamField> changes = exam.changesFrom(past.exam());
        return changes.contains(ExamField.DECKS) || past.result() != null && changes.contains(ExamField.DATE);
    }

    private Forecast forecast(UUID learner, Exam exam, Instant now) {
        List<CoveredCard> cards = store.coveredCards(learner, exam.id(), DailyReviewScheduler.PROFILE);
        OptionalDouble recall = cards.stream()
            .map(CoveredCard::memory)
            .filter(Objects::nonNull)
            .mapToDouble(memory -> scheduler.recallOn(exam.date(), memory))
            .average();
        return new Forecast(
            now,
            exam.date(),
            ChronoUnit.DAYS.between(DailyReviewScheduler.studyDate(now), exam.date()),
            exam.covers(),
            cards.size(),
            cards.stream().filter(card -> !card.reviewed() && !card.paused()).count(),
            cards.stream().filter(CoveredCard::reviewed).count(),
            recall.isPresent() ? recall.getAsDouble() : null,
            DailyReviewScheduler.PROFILE);
    }

    /** Removes the exam. Removing it again changes nothing. */
    @Transactional
    public Exams remove(UUID id) {
        UUID learner = learners.lockCurrent();
        store.remove(learner, id);
        return read(learner, today());
    }

    /** Saves how a past exam went. A score needs a feeling, sent with it or saved before. */
    @Transactional
    public Exams saveResult(UUID id, ResultDraft draft) {
        ExamScore score = checkedScore(draft);
        UUID learner = learners.lockCurrent();
        Instant now = clock.instant();
        LocalDate today = DailyReviewScheduler.studyDate(now);
        SavedExam exam = pastExam(learner, id, today);
        ExamResult saved = exam.result();
        ExamFeel feel = draft.feel() == null && saved != null ? saved.feel() : draft.feel();
        if (feel == null) {
            throw new ExamProblem(ExamProblem.Kind.EXAM_CHANGED);
        }
        ExamScore keptScore = saved == null ? null : saved.score();
        store.saveResult(learner, exam, new ExamResult(feel, score == null ? keptScore : score, now));
        return read(learner, today);
    }

    /** Removes how a past exam went. The exam list still offers the answer, but Today doesn't ask for it again. */
    @Transactional
    public Exams removeResult(UUID id) {
        UUID learner = learners.lockCurrent();
        LocalDate today = today();
        SavedExam exam = pastExam(learner, id, today);
        if (exam.result() != null) {
            store.removeResult(learner, id, dayAfterLastQuestion(exam));
        }
        return read(learner, today);
    }

    /** Puts off what Today asks about a past exam: how it went for good, and its score for two days. */
    @Transactional
    public Exams askLater(UUID id) {
        UUID learner = learners.lockCurrent();
        LocalDate today = today();
        SavedExam exam = pastExam(learner, id, today);
        store.askAfter(
            learner,
            exam,
            exam.result() == null ? dayAfterLastQuestion(exam) : today.plusDays(DAYS_UNTIL_SCORE_IS_ASKED_AGAIN));
        return read(learner, today);
    }

    /** Pauses the chosen decks of a past exam, all or none, and remembers the answer. A paused deck stays paused. */
    @Transactional
    public Exams pauseDecks(UUID id, PauseDraft draft) {
        List<String> chosen = checkedDecks(draft.decks());
        UUID learner = learners.lockCurrent();
        LocalDate today = today();
        SavedExam exam = pastExam(learner, id, today);
        if (!Set.copyOf(exam.exam().covers()).containsAll(chosen)) {
            throw new ExamProblem(ExamProblem.Kind.DECK_UNAVAILABLE);
        }
        chosen.forEach(topic -> pause(learner, topic));
        store.savePauseAnswer(learner, exam);
        return read(learner, today);
    }

    private void pause(UUID learner, String topic) {
        long id = Long.parseLong(topic.substring(topic.indexOf('-') + 1));
        if (topic.startsWith("deck-")) {
            decks.setArchived(learner, id, true);
        } else {
            library.setReviewsPaused(learner, id, true);
        }
    }

    private static LocalDate dayAfterLastQuestion(SavedExam exam) {
        return exam.exam().date().plusDays(DAYS_THAT_ASK + 1L);
    }

    private SavedExam pastExam(UUID learner, UUID id, LocalDate today) {
        return withId(store.exams(learner), id).filter(saved -> saved.exam().date().isBefore(today))
            .orElseThrow(() -> new ExamProblem(ExamProblem.Kind.EXAM_CHANGED));
    }

    private static Optional<SavedExam> withId(List<SavedExam> exams, UUID id) {
        return exams.stream().filter(saved -> saved.exam().id().equals(id)).findFirst();
    }

    private Exams read(UUID learner, LocalDate today) {
        List<DatedExam> exams = datedExams(learner, today);
        List<LocalDate> days = exams.stream()
            .map(DatedExam::date)
            .filter(day -> !day.isBefore(today))
            .distinct()
            .toList();
        if (days.isEmpty()) {
            return new Exams(today, latestDate(today), exams, store.choices(learner), null, null);
        }
        LocalDate nearestDay = days.getFirst();
        LocalDate firstStartDay = days.stream().filter(today::isBefore).findFirst().orElse(null);
        var waiting = firstStartDay == null
            ? null
            : store.waitingCards(learner, firstStartDay, windowEnd(firstStartDay, today), today);
        var nearest = new NearestExamDay(
            nearestDay,
            waiting == null || nearestDay.equals(today) ? null : newCardsInDateOrder(waiting, nearestDay, today),
            ChronoUnit.DAYS.between(today, nearestDay) > DAYS_THAT_SHOW_STUDY_DONE
                ? null
                : store.studyDone(learner, nearestDay));
        var nextStartDay = waiting == null
            ? null
            : new NextStartDay(
                firstStartDay,
                new NewCards(
                    waiting.byDay().getOrDefault(firstStartDay, 0L),
                    waiting.pace().startableBefore(firstStartDay, today),
                    waiting.pace().dailyLimit()));
        return new Exams(today, latestDate(today), exams, store.choices(learner), nearest, nextStartDay);
    }

    private static LocalDate windowEnd(LocalDate firstStartDay, LocalDate today) {
        LocalDate twoWeeksOut = today.plusDays(ReviewStore.EXAM_FIRST_DAYS);
        return firstStartDay.isAfter(twoWeeksOut) ? firstStartDay : twoWeeksOut;
    }

    /**
     * Adds up the cards each exam day needs, in date order, as exam-first order serves them. The day that leaves the
     * most cards unstarted gives the count; with none left over, the nearest day does.
     */
    private static NewCards newCardsInDateOrder(WaitingCards waiting, LocalDate nearestDay, LocalDate today) {
        var pace = waiting.pace();
        var result = new NewCards(
            waiting.byDay().getOrDefault(nearestDay, 0L),
            pace.startableBefore(nearestDay, today),
            pace.dailyLimit());
        long needed = 0;
        long largestShortfall = 0;
        for (var day : waiting.byDay().entrySet()) {
            needed += day.getValue();
            long startable = pace.startableBefore(day.getKey(), today);
            if (needed - startable > largestShortfall) {
                largestShortfall = needed - startable;
                result = new NewCards(needed, startable, pace.dailyLimit());
            }
        }
        return result;
    }

    private List<DatedExam> datedExams(UUID learner, LocalDate today) {
        List<SavedExam> exams = store.exams(learner);
        List<UUID> answeredToday = exams.stream()
            .filter(saved -> saved.result() != null && today.equals(savedOn(saved.result())))
            .map(saved -> saved.exam().id())
            .toList();
        Map<UUID, Long> studyDays = answeredToday.isEmpty() ? Map.of() : store.studyDays(learner, answeredToday);
        return exams.stream().map(saved -> dated(saved, today, studyDays.get(saved.exam().id()))).toList();
    }

    private static DatedExam dated(SavedExam saved, LocalDate today, @Nullable Long studyDays) {
        Exam exam = saved.exam();
        return new DatedExam(
            exam.id(),
            exam.name(),
            exam.date(),
            exam.type(),
            ChronoUnit.DAYS.between(today, exam.date()),
            exam.covers(),
            saved.result() == null ? null : dated(saved.result(), studyDays),
            saved.askAfter(),
            saved.pauseAnswered());
    }

    private static DatedResult dated(ExamResult result, @Nullable Long studyDays) {
        ExamScore score = result.score();
        LocalDate savedOn = savedOn(result);
        return score == null
            ? new DatedResult(result.feel(), null, null, null, savedOn, studyDays)
            : new DatedResult(result.feel(), score.score(), score.total(), score.kind(), savedOn, studyDays);
    }

    private static LocalDate savedOn(ExamResult result) {
        return DailyReviewScheduler.studyDate(result.changedAt());
    }

    private static LocalDate latestDate(LocalDate today) {
        return today.plusYears(1);
    }

    private LocalDate today() {
        return DailyReviewScheduler.studyDate(clock.instant());
    }

    private static String checkedName(@Nullable String name) {
        try {
            return new ExamName(name).value();
        } catch (IllegalArgumentException invalid) {
            throw new ExamProblem(ExamProblem.Kind.INVALID_EXAM, invalid);
        }
    }

    private static @Nullable ExamScore checkedScore(ResultDraft draft) {
        if (draft.score() == null && draft.total() == null && draft.scoreKind() == null && draft.feel() != null) {
            return null;
        }
        if (draft.score() == null || draft.total() == null || draft.scoreKind() == null) {
            throw new ExamProblem(ExamProblem.Kind.INVALID_RESULT);
        }
        try {
            return new ExamScore(draft.score(), draft.total(), draft.scoreKind());
        } catch (IllegalArgumentException invalid) {
            throw new ExamProblem(ExamProblem.Kind.INVALID_RESULT, invalid);
        }
    }

    private static List<String> checkedDecks(@Nullable List<@Nullable String> topics) {
        if (topics == null
            || topics.size() > MAX_COVERED
            || topics.stream().anyMatch(Objects::isNull)
            || new HashSet<>(topics).size() < topics.size()) {
            throw new ExamProblem(ExamProblem.Kind.INVALID_EXAM);
        }
        return List.copyOf(topics);
    }
}
