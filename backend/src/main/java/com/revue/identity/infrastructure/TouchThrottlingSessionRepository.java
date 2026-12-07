package com.revue.identity.infrastructure;

import java.time.Duration;
import java.time.Instant;
import java.util.Set;
import org.jspecify.annotations.Nullable;
import org.springframework.session.Session;
import org.springframework.session.SessionRepository;

/**
 * Writing the last access time on every request took 9–14% of request CPU in profiling. Comparing with the stored time
 * lets every instance make the same choice. Capping the skip at half the idle timeout keeps a session with a short
 * timeout alive while requests keep arriving.
 */
final class TouchThrottlingSessionRepository
    implements SessionRepository<TouchThrottlingSessionRepository.ThrottledSession> {
    private final SessionRepository<? extends Session> sessions;
    private final Duration touchInterval;

    TouchThrottlingSessionRepository(SessionRepository<? extends Session> sessions, Duration touchInterval) {
        this.sessions = sessions;
        this.touchInterval = touchInterval;
    }

    @Override
    public ThrottledSession createSession() {
        return created(sessions);
    }

    @Override
    public void save(ThrottledSession session) {
        session.save.run();
    }

    @Override
    public @Nullable ThrottledSession findById(String id) {
        return found(sessions, id);
    }

    @Override
    public void deleteById(String id) {
        sessions.deleteById(id);
    }

    private <S extends Session> ThrottledSession created(SessionRepository<S> repository) {
        return throttled(repository, repository.createSession());
    }

    private <S extends Session> @Nullable ThrottledSession found(SessionRepository<S> repository, String id) {
        S stored = SessionTransactions.lookup(repository, id);
        return stored == null ? null : throttled(repository, stored);
    }

    private <S extends Session> ThrottledSession throttled(SessionRepository<S> repository, S session) {
        return new ThrottledSession(session, () -> repository.save(session), touchInterval);
    }

    static final class ThrottledSession implements Session {
        private final Session delegate;
        private final Runnable save;
        private final Duration touchInterval;

        private ThrottledSession(Session delegate, Runnable save, Duration touchInterval) {
            this.delegate = delegate;
            this.save = save;
            this.touchInterval = touchInterval;
        }

        @Override
        public void setLastAccessedTime(Instant lastAccessedTime) {
            Duration halfIdleTimeout = delegate.getMaxInactiveInterval().dividedBy(2);
            Duration skipWindow = touchInterval.compareTo(halfIdleTimeout) < 0 ? touchInterval : halfIdleTimeout;
            if (Duration.between(delegate.getLastAccessedTime(), lastAccessedTime).compareTo(skipWindow) >= 0) {
                delegate.setLastAccessedTime(lastAccessedTime);
            }
        }

        @Override
        public Instant getLastAccessedTime() {
            return delegate.getLastAccessedTime();
        }

        @Override
        public String getId() {
            return delegate.getId();
        }

        @Override
        public String changeSessionId() {
            return delegate.changeSessionId();
        }

        @Override
        public <T> @Nullable T getAttribute(String attributeName) {
            return delegate.getAttribute(attributeName);
        }

        @Override
        public Set<String> getAttributeNames() {
            return delegate.getAttributeNames();
        }

        @Override
        public void setAttribute(String attributeName, @Nullable Object attributeValue) {
            delegate.setAttribute(attributeName, attributeValue);
        }

        @Override
        public void removeAttribute(String attributeName) {
            delegate.removeAttribute(attributeName);
        }

        @Override
        public Instant getCreationTime() {
            return delegate.getCreationTime();
        }

        @Override
        public void setMaxInactiveInterval(Duration interval) {
            delegate.setMaxInactiveInterval(interval);
        }

        @Override
        public Duration getMaxInactiveInterval() {
            return delegate.getMaxInactiveInterval();
        }

        @Override
        public boolean isExpired() {
            return delegate.isExpired();
        }
    }
}
