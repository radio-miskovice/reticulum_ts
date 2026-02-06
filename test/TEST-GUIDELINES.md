# TESTING GUIDELINES

## Reticulum instantiation

1. If the test needs reticulum to be instantiated, it must always use tmp/ as the configuration directory
2. If the test needs reticulum to be instantiated, it must always use the tmp/test_config as configuration file
3. Guessing method names in tests id strictly forbidden. All function and method calls must follow the typescript implementation in src/
4. If the instantiated module contains asynchronous jobs (Transport, interfaces, etc.) there always must be awaited shutdown before the end of the test run. Leaving behind running instances of nodejs must be not only prevented, but it must also be verified before the test ends.
