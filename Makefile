.DEFAULT_GOAL := frontend
.PHONY: help frontend server backend solo solo-build solo-data solo-test simulator

export COIN_SERVER_ADDR ?= 127.0.0.1:4174
export COIN_SOLO_DATA ?= $(CURDIR)/data/solo/live

help:
	@printf '%s\n' \
		"make solo        启动单人转盘和对局服务，打开 http://$$COIN_SERVER_ADDR/solo" \
		"make server      与 make solo 相同，也可用 make backend" \
		"make solo-build  重新生成单人转盘 HTML" \
		"make solo-data   查看存档和碰钉记录数量（$$COIN_SOLO_DATA/matches.sqlite）" \
		"make solo-test   验证续局、碰钉和奖票结算" \
		"make frontend    启动前端开发服务" \
		"make simulator   启动本地平衡模拟器"

frontend: games/node_modules/.bin/tsx
	npm --prefix games run dev

games/node_modules/.bin/tsx:
	npm --prefix games ci

solo-build: games/node_modules/.bin/tsx
	cd games && node --import tsx scripts/build.ts --solo

solo backend: server

server: solo-build
	@case "$$COIN_SOLO_DATA" in /*) ;; *) export COIN_SOLO_DATA="$$PWD/$$COIN_SOLO_DATA" ;; esac; \
	cd server && exec go run ./cmd/coinbandit

solo-data:
	@db="$$COIN_SOLO_DATA/matches.sqlite"; \
	printf '对局数据库 %s\n' "$$db"; \
	if [ ! -e "$$db" ]; then printf '%s\n' '尚无存档。make solo 启动时会创建数据库。'; exit 0; fi; \
	sqlite3 -readonly -line "$$db" \
		"SELECT (SELECT count(*) FROM games WHERE active = 1) AS 可续对局, \
		        (SELECT count(*) FROM games WHERE active = 0) AS 已归档对局, \
		        (SELECT count(*) FROM events WHERE kind = 'pin') AS 碰钉记录, \
		        (SELECT count(*) FROM receipts) AS 操作回执;"

solo-test: games/node_modules/.bin/tsx
	cd games && node --import tsx --test tests/server-solo.test.ts

simulator: games/node_modules/.bin/tsx
	npm --prefix games run simulator
