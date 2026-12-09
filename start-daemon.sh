#!/bin/bash

# Start the gateway daemon from the repository root.
echo "Starting the Claude LLM Gateway daemon..."

cd "$(dirname "$0")"

./scripts/daemon.sh stop 2>/dev/null

./scripts/daemon.sh start

echo ""
echo "Status:"
./scripts/daemon.sh status

echo ""
echo "Web UI:"
echo "   http://localhost:8765"
echo ""
echo "Commands:"
echo "   ./scripts/daemon.sh status"
echo "   ./scripts/daemon.sh stop"
echo "   ./scripts/daemon.sh restart"
echo "   ./scripts/daemon.sh logs"
echo "   ./scripts/daemon.sh health"
