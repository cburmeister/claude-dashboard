PYTHON ?= python3
# The interpreter itself, not a version-manager shim: launchd runs without your shell.
PYTHON_BIN := $(shell $(PYTHON) -c "import sys; print(sys.executable)")
LABEL = local.claude-dashboard
PLIST = $(HOME)/Library/LaunchAgents/$(LABEL).plist
LOG = $(HOME)/Library/Logs/claude-dashboard.log
URL = http://127.0.0.1:7879
# The "When you prompt" table needs this machine's time zone inside the container.
GRAFANA_TZ = $(or $(TZ),$(shell readlink /etc/localtime | sed 's|.*/zoneinfo/||'))

.PHONY: run ingest test install uninstall restart logs grafana grafana-down open

run:  ## collect in the foreground
	$(PYTHON) -m claude_dashboard collect

ingest:  ## one collection pass, then exit
	$(PYTHON) -m claude_dashboard ingest

test:
	$(PYTHON) -m unittest discover -s tests

install:  ## collect at login, as a launchd agent
	mkdir -p $(HOME)/Library/LaunchAgents $(HOME)/Library/Logs
	sed -e "s|@LABEL@|$(LABEL)|" -e "s|@PYTHON@|$(PYTHON_BIN)|" -e "s|@ROOT@|$(CURDIR)|" \
	    -e "s|@LOG@|$(LOG)|" -e "s|@HOME@|$(HOME)|" launchd/claude-dashboard.plist.in > $(PLIST)
	launchctl bootout gui/$$(id -u)/$(LABEL) 2>/dev/null || true
	launchctl bootstrap gui/$$(id -u) $(PLIST)
	@echo "collecting, log in $(LOG). Next: make grafana"

uninstall:
	launchctl bootout gui/$$(id -u)/$(LABEL) 2>/dev/null || true
	rm -f $(PLIST)

restart:
	launchctl kickstart -k gui/$$(id -u)/$(LABEL)

logs:
	tail -f $(LOG)

grafana:  ## the board, on :7879 (needs Docker)
	TZ=$(GRAFANA_TZ) docker compose --project-directory grafana up -d
	@echo "running at $(URL)"

grafana-down:
	docker compose --project-directory grafana down

open:
	open $(URL)
