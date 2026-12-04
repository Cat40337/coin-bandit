.PHONY: frontend server backend simulator

frontend: games/node_modules/.bin/tsx
	npm --prefix games run dev

games/node_modules/.bin/tsx:
	npm --prefix games ci

server:
	cd server && go run ./cmd/coinbandit

backend: server

simulator: games/node_modules/.bin/tsx
	npm --prefix games run simulator
