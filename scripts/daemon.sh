#!/bin/bash

# Start, stop, and inspect the Claude LLM Gateway background process.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
PID_FILE="$PROJECT_DIR/claude-gateway.pid"
LOG_FILE="$PROJECT_DIR/logs/gateway.log"
ERROR_LOG_FILE="$PROJECT_DIR/logs/gateway-error.log"

mkdir -p "$PROJECT_DIR/logs"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

print_status() {
    echo -e "${GREEN}[INFO]${NC} $1"
}

print_warning() {
    echo -e "${YELLOW}[WARN]${NC} $1"
}

print_error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

print_info() {
    echo -e "${BLUE}[DEBUG]${NC} $1"
}

is_running() {
    if [ -f "$PID_FILE" ]; then
        local pid=$(cat "$PID_FILE")
        if ps -p "$pid" > /dev/null 2>&1; then
            return 0
        else
            # Stale pid file: the process is already gone.
            rm -f "$PID_FILE"
            return 1
        fi
    else
        return 1
    fi
}

get_status() {
    if is_running; then
        local pid=$(cat "$PID_FILE")
        echo "running (PID: $pid)"
        return 0
    else
        echo "stopped"
        return 1
    fi
}

start_service() {
    print_info "Starting Claude LLM Gateway..."
    
    if is_running; then
        local pid=$(cat "$PID_FILE")
        print_warning "Already running (PID: $pid)"
        return 1
    fi
    
    cd "$PROJECT_DIR" || {
        print_error "Cannot enter project directory: $PROJECT_DIR"
        return 1
    }
    
    if ! command -v node &> /dev/null; then
        print_error "Node.js is not installed"
        return 1
    fi
    
    if [ ! -f "package.json" ]; then
        print_error "package.json was not found"
        return 1
    fi
    
    if [ -f ".env" ]; then
        set -a
        source .env
        set +a
        print_info "Loaded .env"
    else
        print_warning ".env was not found"
    fi
    
    print_info "Starting the gateway process..."
    nohup node src/server.js > "$LOG_FILE" 2> "$ERROR_LOG_FILE" & 
    local pid=$!
    
    echo "$pid" > "$PID_FILE"
    
    sleep 3
    
    if is_running; then
        print_status "Claude LLM Gateway is running"
        print_info "PID: $pid"
        print_info "Web UI: http://localhost:8765"
        print_info "API: http://localhost:8765/v1/messages"
        print_info "Log: $LOG_FILE"
        print_info "Error log: $ERROR_LOG_FILE"
        return 0
    else
        print_error "The gateway failed to start"
        if [ -f "$ERROR_LOG_FILE" ]; then
            print_error "Recent errors:"
            tail -10 "$ERROR_LOG_FILE"
        fi
        return 1
    fi
}

stop_service() {
    print_info "Stopping Claude LLM Gateway..."
    
    if ! is_running; then
        print_warning "The gateway is not running"
        return 1
    fi
    
    local pid=$(cat "$PID_FILE")
    print_info "Stopping PID $pid"
    
    kill "$pid" 2>/dev/null
    
    local count=0
    while is_running && [ $count -lt 10 ]; do
        sleep 1
        count=$((count + 1))
    done
    
    if is_running; then
        print_warning "Sending SIGKILL..."
        kill -9 "$pid" 2>/dev/null
        sleep 1
    fi
    
    rm -f "$PID_FILE"
    
    if ! is_running; then
        print_status "Gateway stopped"
        return 0
    else
        print_error "Could not stop the gateway"
        return 1
    fi
}

restart_service() {
    print_info "Restarting Claude LLM Gateway..."
    stop_service
    sleep 2
    start_service
}

show_status() {
    local status=$(get_status)
    if is_running; then
        local pid=$(cat "$PID_FILE")
        print_status "Status: ${GREEN}$status${NC}"
        
        if command -v ps &> /dev/null; then
            print_info "Process:"
            if [[ "$OSTYPE" == "darwin"* ]]; then
                ps -p "$pid" -o pid,ppid,command,etime,%cpu,%mem | tail -n +2 | while read line; do
                    echo "  $line"
                done
            else
                ps -p "$pid" -o pid,ppid,cmd,etime,pcpu,pmem --no-headers | while read line; do
                    echo "  $line"
                done
            fi
        fi
        
        if command -v lsof &> /dev/null; then
            local port_info=$(lsof -i :8765 -t 2>/dev/null)
            if [ ! -z "$port_info" ]; then
                print_info "Port 8765 is in use"
            fi
        fi
        
        if [ -f "$LOG_FILE" ]; then
            print_info "Last 10 log lines:"
            tail -10 "$LOG_FILE" | sed 's/^/  /'
        fi
        
    else
        print_error "Status: ${RED}$status${NC}"
    fi
}

show_logs() {
    local lines=${1:-50}
    
    if [ -f "$LOG_FILE" ]; then
        print_info "Last $lines log lines:"
        echo "----------------------------------------"
        tail -n "$lines" "$LOG_FILE"
        echo "----------------------------------------"
    else
        print_warning "Log file not found: $LOG_FILE"
    fi
    
    if [ -f "$ERROR_LOG_FILE" ] && [ -s "$ERROR_LOG_FILE" ]; then
        print_warning "Error log:"
        echo "----------------------------------------"
        tail -n "$lines" "$ERROR_LOG_FILE"
        echo "----------------------------------------"
    fi
}

follow_logs() {
    if [ -f "$LOG_FILE" ]; then
        print_info "Following the log. Press Ctrl+C to stop."
        tail -f "$LOG_FILE"
    else
        print_warning "Log file not found: $LOG_FILE"
    fi
}

clean_logs() {
    print_info "Clearing log files..."
    
    if [ -f "$LOG_FILE" ]; then
        > "$LOG_FILE"
        print_status "Cleared $LOG_FILE"
    fi
    
    if [ -f "$ERROR_LOG_FILE" ]; then
        > "$ERROR_LOG_FILE"
        print_status "Cleared $ERROR_LOG_FILE"
    fi
}

health_check() {
    if ! is_running; then
        print_error "The gateway is not running"
        return 1
    fi
    
    print_info "Running health checks..."
    
    if command -v curl &> /dev/null; then
        local health_response=$(curl -s -w "%{http_code}" -o /dev/null "http://localhost:8765/health" 2>/dev/null)
        if [ "$health_response" = "200" ]; then
            print_status "HTTP health check passed"
        else
            print_error "HTTP health check failed (status $health_response)"
            return 1
        fi
    else
        print_warning "curl is not installed; skipping the HTTP check"
    fi
    
    local pid=$(cat "$PID_FILE")
    if ps -p "$pid" > /dev/null 2>&1; then
        print_status "Process health check passed"
    else
        print_error "Process health check failed"
        return 1
    fi
    
    print_status "All health checks passed"
    return 0
}

show_help() {
    echo "Claude LLM Gateway daemon"
    echo ""
    echo "Usage: $0 {start|stop|restart|status|logs|follow|clean|health|help}"
    echo ""
    echo "Commands:"
    echo "  start    Start the gateway"
    echo "  stop     Stop the gateway"
    echo "  restart  Restart the gateway"
    echo "  status   Show whether it is running"
    echo "  logs     Print logs (optional line count, default 50)"
    echo "  follow   Follow the log until Ctrl+C"
    echo "  clean    Truncate the log files"
    echo "  health   Check the process and /health"
    echo "  help     Show this help"
    echo ""
    echo "Examples:"
    echo "  $0 start"
    echo "  $0 logs 100"
    echo "  $0 follow"
    echo ""
    echo "Files:"
    echo "  PID:       $PID_FILE"
    echo "  Log:       $LOG_FILE"
    echo "  Error log: $ERROR_LOG_FILE"
}

case "$1" in
    start)
        start_service
        ;;
    stop)
        stop_service
        ;;
    restart)
        restart_service
        ;;
    status)
        show_status
        ;;
    logs)
        show_logs "$2"
        ;;
    follow)
        follow_logs
        ;;
    clean)
        clean_logs
        ;;
    health)
        health_check
        ;;
    help|--help|-h)
        show_help
        ;;
    *)
        echo "Error: unknown command '$1'"
        echo ""
        show_help
        exit 1
        ;;
esac
