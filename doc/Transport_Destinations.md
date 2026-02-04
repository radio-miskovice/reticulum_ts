# Transport Destinations

| App Name | Aspects | Direction | Type | Purpose |
|---|---|---|---|---|
| rnstransport | path.request | IN | PLAIN | Request path to destination |
| rnstransport | tunnel.synthesize | IN | PLAIN | Synthesize tunnel to destination |
| rnstransport | management.remote | IN | LINK | Remote management link |
| rnstransport | probe | IN | SINGLE | Probe destination (if enabled) |



## Remote Management Paths for rnstransport.management.remote

| Path | Handler method | Allow | Allowed list |
|--|--|--|--|
| /status | remoteStatusHandler | LIST | remoteManagementAllowed |
| /path | remotePathHandler | LIST | remoteManagementAllowed |

## Persistent tables

| Table (property) | path | format |
|-|-|-|
