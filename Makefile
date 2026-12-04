.PHONY: frontend server backend simulator

frontend: games/node_modules/.bin/tsx
	npm --prefix games run dev

games/node_modules/.bin/tsx:
	npm --prefix games ci

server: games/node_modules/.bin/tsx
	cd server && go run ./cmd/coinbandit

backend: server

simulator: games/node_modules/.bin/tsx
	npm --prefix games run simulator
