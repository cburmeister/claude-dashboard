PYTHON ?= python3
# The interpreter itself, not a version-manager shim: launchd runs without your shell.
PYTHON_BIN := $(shell $(PYTHON) -c "import sys; print(sys.executable)")
LABEL = local.claude-dashboard
PLIST = $(HOME)/Library/LaunchAgents/$(LABEL).plist
LOG = $(HOME)/Library/Logs/claude-dashboard.log
URL = http://127.0.0.1:$(shell $(PYTHON) -c "from claude_dashboard import config; print(config.PORT)")

.PHONY: run ingest test install uninstall restart logs open web dev lint

web: frontend/node_modules  ## build the page into web/
	cd frontend && npm run build

frontend/node_modules: frontend/package-lock.json
	cd frontend && npm ci
	touch $@

dev:  ## the page with hot reload on :5173, against the dashboard running on :7878
	cd frontend && npm run dev

lint: frontend/node_modules  ## type-check and lint the page
	cd frontend && npm run lint

run: web  ## serve in the foreground
	$(PYTHON) -m claude_dashboard serve

ingest:  ## one collection pass, then exit
	$(PYTHON) -m claude_dashboard ingest

test:
	$(PYTHON) -m unittest discover -s tests

install: web  ## run at login as a launchd agent
	mkdir -p $(HOME)/Library/LaunchAgents $(HOME)/Library/Logs
	sed -e "s|@LABEL@|$(LABEL)|" -e "s|@PYTHON@|$(PYTHON_BIN)|" -e "s|@ROOT@|$(CURDIR)|" \
	    -e "s|@LOG@|$(LOG)|" -e "s|@HOME@|$(HOME)|" launchd/claude-dashboard.plist.in > $(PLIST)
	launchctl bootout gui/$$(id -u)/$(LABEL) 2>/dev/null || true
	launchctl bootstrap gui/$$(id -u) $(PLIST)
	@echo "running at $(URL), log in $(LOG)"

uninstall:
	launchctl bootout gui/$$(id -u)/$(LABEL) 2>/dev/null || true
	rm -f $(PLIST)

restart:
	launchctl kickstart -k gui/$$(id -u)/$(LABEL)

logs:
	tail -f $(LOG)

open:
	open $(URL)
