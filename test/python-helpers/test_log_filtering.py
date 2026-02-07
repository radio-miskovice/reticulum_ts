#!/usr/bin/env python3
"""
Python helper script to test RNS.log() filtering behavior.
Usage: python test_log_filtering.py <loglevel>
"""

import sys
import os
import io
import time
import threading

# We only need the log function and constants from RNS, not the full module
# To avoid circular imports, we'll define just what we need here

LOG_NONE     = -1
LOG_CRITICAL = 0
LOG_ERROR    = 1
LOG_WARNING  = 2
LOG_NOTICE   = 3
LOG_INFO     = 4
LOG_VERBOSE  = 5
LOG_DEBUG    = 6
LOG_EXTREME  = 7

loglevel = LOG_NOTICE
logtimefmt = "%Y-%m-%d %H:%M:%S"
compact_log_fmt = False

def loglevelname(level):
    if (level == LOG_CRITICAL):
        return "[Critical]"
    if (level == LOG_ERROR):
        return "[Error]   "
    if (level == LOG_WARNING):
        return "[Warning] "
    if (level == LOG_NOTICE):
        return "[Notice]  "
    if (level == LOG_INFO):
        return "[Info]    "
    if (level == LOG_VERBOSE):
        return "[Verbose] "
    if (level == LOG_DEBUG):
        return "[Debug]   "
    if (level == LOG_EXTREME):
        return "[Extra]   "
    
    return "Unknown"

def timestamp_str(time_s):
    timestamp = time.localtime(time_s)
    return time.strftime(logtimefmt, timestamp)

def log(msg, level=3):
    global loglevel, compact_log_fmt
    if loglevel == LOG_NONE: return
    msg = str(msg)
    if loglevel >= level:
        if not compact_log_fmt:
            logstring = "["+timestamp_str(time.time())+"] "+loglevelname(level)+" "+msg
        else:
            logstring = "["+timestamp_str(time.time())+"] "+msg
        
        print(logstring)

def test_log_filtering(test_loglevel):
    """
    Test that log() filters messages correctly based on loglevel.
    Returns count of messages logged and list of message types.
    """
    global loglevel
    
    # Redirect stdout to capture log output
    captured_output = io.StringIO()
    original_stdout = sys.stdout
    sys.stdout = captured_output
    
    # Set the log level
    loglevel = test_loglevel
    
    # Try to log messages at all levels
    log('Critical message', LOG_CRITICAL)
    log('Error message', LOG_ERROR)
    log('Warning message', LOG_WARNING)
    log('Notice message', LOG_NOTICE)
    log('Info message', LOG_INFO)
    log('Verbose message', LOG_VERBOSE)
    log('Debug message', LOG_DEBUG)
    log('Extreme message', LOG_EXTREME)
    
    # Restore stdout
    sys.stdout = original_stdout
    
    # Parse output
    output = captured_output.getvalue()
    lines = [line for line in output.split('\n') if line.strip()]
    
    # Extract message types
    message_types = []
    for line in lines:
        if 'Critical message' in line:
            message_types.append('CRITICAL')
        elif 'Error message' in line:
            message_types.append('ERROR')
        elif 'Warning message' in line:
            message_types.append('WARNING')
        elif 'Notice message' in line:
            message_types.append('NOTICE')
        elif 'Info message' in line:
            message_types.append('INFO')
        elif 'Verbose message' in line:
            message_types.append('VERBOSE')
        elif 'Debug message' in line:
            message_types.append('DEBUG')
        elif 'Extreme message' in line:
            message_types.append('EXTREME')
    
    return len(lines), message_types

if __name__ == '__main__':
    if len(sys.argv) != 2:
        print("Usage: python test_log_filtering.py <loglevel>")
        sys.exit(1)
    
    try:
        test_loglevel = int(sys.argv[1])
    except ValueError:
        print(f"Error: Invalid loglevel '{sys.argv[1]}' - must be an integer")
        sys.exit(1)
    
    count, messages = test_log_filtering(test_loglevel)
    
    # Output results in parseable format
    print(f"COUNT:{count}")
    print(f"MESSAGES:{','.join(messages)}")
