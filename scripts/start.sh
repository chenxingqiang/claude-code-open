#!/bin/bash
# Start Claude LLM Gateway from a local checkout.

set -e

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

echo -e "${BLUE}Starting Claude LLM Gateway...${NC}"

if ! command -v node &> /dev/null; then
    echo -e "${RED}Node.js is not installed. Install it from https://nodejs.org/${NC}"
    exit 1
fi

NODE_VERSION=$(node --version | cut -d'v' -f2 | cut -d'.' -f1)
if [ "$NODE_VERSION" -lt 16 ]; then
    echo -e "${RED}Node.js 16 or newer is required${NC}"
    exit 1
fi

echo -e "${GREEN}Node.js $(node --version)${NC}"

if [ ! -f "package.json" ]; then
    echo -e "${RED}Run this script from the project root${NC}"
    exit 1
fi

if [ ! -d "node_modules" ] || [ ! -f "node_modules/.installed" ]; then
    echo -e "${YELLOW}Installing dependencies...${NC}"
    npm install
    if [ $? -eq 0 ]; then
        touch node_modules/.installed
        echo -e "${GREEN}Dependencies installed${NC}"
    else
        echo -e "${RED}npm install failed${NC}"
        exit 1
    fi
else
    echo -e "${GREEN}Dependencies already installed${NC}"
fi

if [ ! -f ".env" ]; then
    echo -e "${YELLOW}Creating .env...${NC}"
    if [ -f ".env.example" ]; then
        cp .env.example .env
        echo -e "${YELLOW}Copied .env.example to .env${NC}"
        echo -e "${YELLOW}Edit .env and set OPENROUTER_API_KEY${NC}"
    else
        echo -e "${RED}.env.example was not found${NC}"
        exit 1
    fi
fi

if [ -f ".env" ]; then
    export $(cat .env | grep -v '^#' | xargs)
    echo -e "${GREEN}Loaded .env${NC}"
fi

mkdir -p config logs

# Refresh the catalog when this install includes the helper.
if [ -f "scripts/update-config.js" ]; then
    echo -e "${BLUE}Checking provider configuration...${NC}"
    node scripts/update-config.js
    if [ $? -ne 0 ]; then
        echo -e "${RED}Configuration update failed${NC}"
        exit 1
    fi
fi

GATEWAY_PORT=${GATEWAY_PORT:-8765}
if lsof -Pi :$GATEWAY_PORT -sTCP:LISTEN -t >/dev/null ; then
    echo -e "${YELLOW}Port $GATEWAY_PORT is already in use${NC}"
    read -p "Stop the process using it? (y/n): " -n 1 -r
    echo
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        lsof -ti:$GATEWAY_PORT | xargs kill -9
        echo -e "${GREEN}Stopped the process on that port${NC}"
    else
        echo -e "${RED}Startup cancelled${NC}"
        exit 1
    fi
fi

echo -e "${BLUE}Starting the API gateway${NC}"
echo -e "${BLUE}Port: $GATEWAY_PORT${NC}"
echo -e "${BLUE}Host: ${GATEWAY_HOST:-localhost}${NC}"

if [ "$NODE_ENV" = "development" ] && command -v nodemon &> /dev/null; then
    echo -e "${YELLOW}Development mode (nodemon)${NC}"
    nodemon src/server.js
else
    node src/server.js
fi
