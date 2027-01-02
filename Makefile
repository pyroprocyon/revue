# Local development commands for Revue.
#
# Run these from WSL (Ubuntu), Linux or macOS. They need GNU Make and
# Docker Compose v2.20.2 or newer. Run `make` to start, or `make help` for the list.
#
# Most targets accept SERVICE=<name> to act on one service only:
#   make logs SERVICE=backend
#   make restart SERVICE=db

SHELL := bash
.SHELLFLAGS := -eu -o pipefail -c
.DEFAULT_GOAL := up

COMPOSE    ?= docker compose
COMPOSE_UP_BUILD ?= --build
SERVICE    ?=
DB_SERVICE ?= db

# Test commands, run inside the backend and frontend folders. Override them if the layout changes.
BACKEND_DIR   ?= backend
FRONTEND_DIR  ?= frontend
BACKEND_TEST  ?= ./mvnw verify
FRONTEND_TEST ?= npx --no-install vitest run
PERF_OUTPUT_DIR ?=
BROWSER_TEST_PART ?=
NODE_RUN := $(abspath scripts/with-node.sh)

# Every Compose target needs a local .env file and a running Docker engine.
PREREQS := .env check-docker

.PHONY: format-java format-frontend e2e browser-regressions perf-startup perf-paint lint install-hooks install-cleanup-helper preview preview-stop previews tooling-test quality quality-local sonar sonar-ide sonar-ide-check check-build-context help start stop up down restart rebuild rebuild-clean logs ps db db-shell reset test check build frontend-install check-docker check-java smoke

help: ## Show this list
	@awk 'BEGIN {FS = ":.*## "} /^[a-zA-Z_-]+:.*## / {printf "  \033[36m%-14s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)

start: up ## Start the full development stack (same as make or make up)

stop: down ## Stop and remove containers, keeping database data (same as make down)

up: $(PREREQS) check-build-context ## Build changed images and start the full development stack
	$(COMPOSE) up --detach $(COMPOSE_UP_BUILD) --wait $(SERVICE)
	@$(COMPOSE) ps
	@if [ -z "$(SERVICE)" ] || [ "$(SERVICE)" = "frontend" ]; then \
	  address=$$($(COMPOSE) port frontend 5173); \
	  printf '\nRevue: http://%s\n' "$$address"; \
	fi

down: $(PREREQS) ## Stop and remove containers (keeps the database)
	$(COMPOSE) down --remove-orphans

restart: $(PREREQS) ## Restart containers without rebuilding (does not pick up code changes)
	$(COMPOSE) restart $(SERVICE)

rebuild: $(PREREQS) check-build-context ## Rebuild images from current code and restart changed containers
	$(COMPOSE) up --detach --build --wait $(SERVICE)
	@$(COMPOSE) ps

rebuild-clean: $(PREREQS) check-build-context ## Rebuild with no cache and fresh base images, then restart
	$(COMPOSE) build --no-cache --pull $(SERVICE)
	$(COMPOSE) up --detach --force-recreate --wait $(SERVICE)
	@$(COMPOSE) ps

logs: $(PREREQS) ## Follow logs, starting from the last 100 lines
	$(COMPOSE) logs --follow --tail=100 $(SERVICE)

ps: $(PREREQS) ## Show container status and ports
	$(COMPOSE) ps

db: $(PREREQS) ## Start only the database (for running the backend from your IDE)
	$(COMPOSE) up --detach --wait $(DB_SERVICE)

db-shell: $(PREREQS) ## Open psql inside the database container
	$(COMPOSE) exec $(DB_SERVICE) sh -c 'psql -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"'

reset: $(PREREQS) ## Delete containers AND the local database (asks first; CONFIRM=yes skips)
	@if [ "$(CONFIRM)" != "yes" ]; then \
	  read -r -p "This deletes all local data for this project. Type 'yes' to continue: " answer || answer=""; \
	  [ "$$answer" = "yes" ] || { echo "Cancelled. Nothing was deleted."; exit 1; }; \
	fi
	$(COMPOSE) down --volumes --remove-orphans

.PHONY: backend-test frontend-test frontend-and-tooling-checks
TEST_TARGETS := backend-test frontend-test
CHECK_TARGETS := lint $(TEST_TARGETS) build tooling-test

test: $(TEST_TARGETS) ## Run both test suites (make -j2 test runs them in parallel)

backend-test: check-docker check-java ## Run backend verification, including database tests
	@test -d "$(BACKEND_DIR)" || { echo "Missing $(BACKEND_DIR)/. Run make test from the repo root."; exit 1; }
	cd "$(BACKEND_DIR)" && $(BACKEND_TEST)

.PHONY: backend-compile
backend-compile: check-java
	cd "$(BACKEND_DIR)" && ./mvnw test-compile

frontend-test: frontend-install ## Install locked frontend packages and run unit tests
	cd "$(FRONTEND_DIR)" && bash "$(NODE_RUN)" bash -c '$(FRONTEND_TEST)'

# npm writes this file last, once every package is in place.
INSTALLED_PACKAGES := $(FRONTEND_DIR)/node_modules/.package-lock.json

frontend-install: $(INSTALLED_PACKAGES) ## Install frontend packages with the pinned Node version, unless they are already current

$(INSTALLED_PACKAGES): $(addprefix $(FRONTEND_DIR)/,package-lock.json package.json .npmrc) .nvmrc
	cd "$(FRONTEND_DIR)" && bash "$(NODE_RUN)" npm ci --prefer-offline

build: frontend-install ## Type-check and build the frontend for production
	cd "$(FRONTEND_DIR)" && bash "$(NODE_RUN)" npm run build

check: $(CHECK_TARGETS) ## Run lint, tests, type checking and the frontend production build

frontend-and-tooling-checks:
	$(MAKE) -j1 $(filter-out backend-test,$(CHECK_TARGETS))

lint: frontend-install ## Lint frontend code and validate Python/shell tooling syntax
	cd "$(FRONTEND_DIR)" && bash "$(NODE_RUN)" npm run lint
	python3 -m py_compile scripts/*.py
	@for script in scripts/*.sh .githooks/pre-push; do bash -n "$$script"; done

format-java: check-java ## Apply the four-space, 120-column Java style to production and test Java
	cd "$(BACKEND_DIR)" && ./mvnw spotless:apply

format-frontend: frontend-install ## Apply the Prettier style to frontend TypeScript
	cd "$(FRONTEND_DIR)" && bash "$(NODE_RUN)" npm run format

install-hooks: ## Enable the local pre-push quality gate without replacing existing hooks
	@existing=$$(git config --get core.hooksPath || true); \
	  case "$$existing" in ""|.githooks) ;; *) echo "Existing hooksPath '$$existing' was preserved. Integrate the quality gate with it first."; exit 1;; esac; \
	  if [ -z "$$existing" ]; then \
	    for hook in "$$(git rev-parse --git-path hooks)"/*; do \
	      case "$$hook" in *.sample) continue;; esac; \
	      if [ -f "$$hook" ]; then \
	        echo "Existing hook '$$hook' was preserved. Integrate the quality gate with it first."; exit 1; \
	      fi; \
	    done; \
	  fi; \
	  git config --local core.hooksPath .githooks

install-cleanup-helper: ## Copy the Docker cleanup helper that a scheduled `run-e2e.py --prune` runs
	install -D -m 600 -t "$(HOME)/.local/lib/revue-e2e" scripts/run-e2e.py scripts/heavy_check.py scripts/local_docker.py scripts/process_control.py

preview: check-docker ## Build the working tree into a preview: PREVIEW=<name> [PREVIEW_PORT=<port>] [PREVIEW_PHONE=<LAN IP>]
	python3 scripts/preview.py start "$(PREVIEW)" $(if $(PREVIEW_PORT),--port "$(PREVIEW_PORT)") $(if $(PREVIEW_PHONE),--phone "$(PREVIEW_PHONE)")

preview-stop: check-docker ## Remove a preview with its database and image: PREVIEW=<name>
	python3 scripts/preview.py stop "$(PREVIEW)"

previews: check-docker ## List previews and when hourly cleanup removes them
	python3 scripts/preview.py list

tooling-test: ## Check that analysis cannot silently omit application code or tests
	python3 -m unittest discover -s scripts -p 'test_*.py'

quality: check-docker ## Run all checks, browser journeys and SonarQube under the checkout lock (requires Docker)
	python3 scripts/check-sonar.py lint browser-regressions check

quality-local: check-build-context ## Run the required local pre-PR checks under the checkout lock, including SonarQube for IDE
	python3 scripts/quality-local-analysis.py

e2e: browser-test-setup ## Run critical student journeys in a production app and database
	cd "$(FRONTEND_DIR)" && bash "$(NODE_RUN)" npm run test:e2e:student

browser-regressions: browser-test-setup ## Run all browser tests, or one part of them with BROWSER_TEST_PART=1/8
	cd "$(FRONTEND_DIR)" && bash "$(NODE_RUN)" npm run test:e2e$(if $(BROWSER_TEST_PART), -- --shard=$(BROWSER_TEST_PART))

.PHONY: browser-test-setup
browser-test-setup: check-build-context frontend-install
	cd "$(FRONTEND_DIR)" && bash "$(NODE_RUN)" npx --no-install playwright install $(PLAYWRIGHT_INSTALL_FLAGS) --only-shell chromium

perf-startup: export REVUE_STARTUP_REPORT_DIR = $(if $(strip $(PERF_OUTPUT_DIR)),$(PERF_OUTPUT_DIR),perf-results/startup)
perf-startup: check-build-context frontend-install ## Measure cold startup on simulated 3G and write a JSON report
	cd "$(FRONTEND_DIR)" && bash "$(NODE_RUN)" npx --no-install playwright install $(PLAYWRIGHT_INSTALL_FLAGS) --only-shell chromium
	cd "$(FRONTEND_DIR)" && audit_output=$$(mktemp -d) && \
	if REVUE_STARTUP_AUDIT=1 bash "$(NODE_RUN)" npm run test:e2e -- startup-audit.spec.ts --output "$$audit_output" --reporter=list; then \
	  rm -rf -- "$$audit_output"; \
	else \
	  printf 'Audit diagnostics saved in %s\n' "$$audit_output" >&2; \
	  exit 1; \
	fi

perf-paint: export REVUE_PAINT_REPORT_DIR = $(if $(strip $(PERF_OUTPUT_DIR)),$(PERF_OUTPUT_DIR),perf-results/paint)
perf-paint: check-build-context frontend-install ## Trace tab-change style, paint and raster at 4x CPU and write a JSON report
	cd "$(FRONTEND_DIR)" && bash "$(NODE_RUN)" npx --no-install playwright install $(PLAYWRIGHT_INSTALL_FLAGS) --only-shell chromium
	cd "$(FRONTEND_DIR)" && REVUE_PAINT_AUDIT=1 bash "$(NODE_RUN)" npm run test:e2e -- paint-audit.spec.ts --output perf-results/paint-diagnostics --reporter=list

sonar: check-docker check-java ## Analyze already compiled Java and installed frontend sources
	python3 scripts/check-sonar.py

sonar-ide: check-java ## Run the IntelliJ SonarQube plugin engine and save its findings
	python3 scripts/heavy_check.py bash "$(NODE_RUN)" bash scripts/scan-sonar-ide.sh

sonar-ide-check: sonar-ide ## Check the fresh IDE report for unresolved findings
	python3 scripts/check-sonar-ide.py

check-build-context: check-docker ## Check the Docker build inputs with isolated fixtures
	bash scripts/check-build-context.sh

smoke: up ## Check Docker build inputs, Vite and its proxy, and the production build served by the backend
	@frontend=$$($(COMPOSE) port frontend 5173); backend=$$($(COMPOSE) port backend 8080); \
	  bash scripts/check-local.sh "http://$$frontend" "http://$$backend"

# Create .env from the example only when .env is missing. An existing .env is never overwritten.
.env:
	@test -f .env.example || { echo "Missing .env.example. Add it to the repo first."; exit 1; }
	@[ -e .env ] || cp .env.example .env
	@echo "Created .env from .env.example. Edit it if you need different local values."

check-docker:
	@docker info >/dev/null 2>&1 || { echo "Docker is not reachable. Start Docker Desktop and turn on WSL integration for this distro."; exit 1; }
	@$(COMPOSE) version >/dev/null 2>&1 || { echo "Docker Compose is missing. Install Compose v2.20.2 or newer."; exit 1; }

check-java:
	@java_bin="$${JAVA_HOME:+$$JAVA_HOME/bin/}java"; \
	  version=$$("$$java_bin" -version 2>&1) || { echo "Java is unavailable. Install Temurin 25 and set JAVA_HOME."; exit 1; }; \
	  [[ "$$version" == *'version "25.'* ]] || { echo "Backend tests require Java 25. Check JAVA_HOME and PATH."; exit 1; }

.PHONY: publish-content capacity-check recovery-check
publish-content: $(PREREQS) ## Publish bundled content explicitly; increment publication-revision.txt when content changes
	$(COMPOSE) run --build --rm publisher

capacity-check: check-docker check-java ## Measure the local HTTP baseline using synthetic content and a disposable database
	cd $(BACKEND_DIR) && ./mvnw -DargLine="-Xms64m -Xmx256m -XX:+UseSerialGC" -Dtest=CapacityBaselineCheck test

recovery-check: check-docker check-java ## Back up and restore synthetic data using disposable PostgreSQL containers
	cd $(BACKEND_DIR) && ./mvnw -Dtest=RecoveryDrillCheck test
