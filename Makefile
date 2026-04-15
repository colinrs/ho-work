.PHONY: dev build install install-server clean

# 安装所有依赖
install:
	npm install
	cd server && npm install

# 本地开发：同时启动 Node.js server 和 Tauri（需要 concurrently）
dev:
	npx concurrently \
		--names "server,tauri" \
		--prefix-colors "cyan,magenta" \
		"cd server && npm run dev" \
		"npm run tauri dev"

# 仅启动 Node.js server（调试用）
dev-server:
	cd server && npm run dev

# 打包安装包（先编译 server，再打包 Tauri）
build:
	cd server && npm run build
	npm run tauri build

# 清理构建产物
clean:
	rm -rf src-tauri/target
	rm -rf dist
	rm -rf server/dist
