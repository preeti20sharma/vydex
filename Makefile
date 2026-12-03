# Shortcuts for macOS, Linux and Git Bash on Windows. Every target is a thin wrapper:
# the README shows the plain commands if `make` is not installed.

SHELL := bash
COMPOSE := docker compose -f infra/docker-compose.yml

ifeq ($(OS),Windows_NT)
  VENV_BIN := backend/.venv/Scripts
else
  VENV_BIN := backend/.venv/bin
endif
PY := $(abspath $(VENV_BIN))/python

.PHONY: help setup setup-backend setup-frontend up down logs migrate seed run worker \
        dev storybook tokens schema api check check-backend check-frontend fmt

help: ## List targets
	@grep -hE '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-16s %s\n", $$1, $$2}'

setup: setup-backend setup-frontend ## Install backend and frontend dependencies

setup-backend: ## Create backend/.venv and install the backend in editable mode
	cd backend && python -m venv .venv && $(PY) -m pip install -U pip && $(PY) -m pip install -e ".[dev]"

setup-frontend: ## Install the pnpm workspace
	cd frontend && corepack enable && pnpm install

up: ## Start the full Docker stack (data stores, web, workers)
	$(COMPOSE) up -d --build

down: ## Stop the Docker stack
	$(COMPOSE) down

logs: ## Follow Docker logs
	$(COMPOSE) logs -f --tail=100

migrate: ## Apply database migrations (host venv)
	cd backend && $(PY) manage.py migrate

seed: ## Load demo data (host venv)
	cd backend && $(PY) manage.py seed_demo

run: ## Run Django with websockets on :8000 (host venv)
	cd backend && $(PY) -m uvicorn config.asgi:application --reload --port 8000

worker: ## Run a Celery worker on every queue (host venv)
	cd backend && $(PY) -m celery -A config worker -l info -Q default,media,packaging,captions

dev: ## Run every frontend app in dev mode
	cd frontend && pnpm dev

storybook: ## Run Storybook on :6006
	cd frontend && pnpm storybook

tokens: ## Regenerate tokens.css from tokens.ts
	cd frontend && pnpm tokens

schema: ## Regenerate backend/schema.yml
	cd backend && $(PY) manage.py spectacular --settings=config.settings.test --validate --file schema.yml

api: schema ## Regenerate the OpenAPI schema and the typed TS client
	cd frontend && pnpm api:generate

fmt: ## Format all code
	cd backend && $(PY) -m ruff check --fix . && $(PY) -m black .
	cd frontend && pnpm format

check: check-backend check-frontend ## Everything CI runs, except Docker

check-backend: ## Lint, typecheck and test the backend
	cd backend && $(PY) -m ruff check . && $(PY) -m black --check . && $(PY) -m mypy . \
	  && $(PY) -m pytest --cov && $(PY) manage.py makemigrations --check --dry-run --settings=config.settings.test

check-frontend: ## Lint, typecheck, test and build the frontend
	cd frontend && pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm build-storybook
