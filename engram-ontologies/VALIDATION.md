# Client sourcing 0.1.0 public validation

Engram source version `0.36.0` (`a84a420ac`):

```text
Profile config and content pin valid: client-sourcing
Extraction valid: client-sourcing identity-test.json 1 nodes, 0 edges
Profile config and content pin valid: client-sourcing-fr
Extraction valid: client-sourcing-fr reference.json 918 nodes, 1128 edges
```

The generic run used a synthetic organisation. The France run used the
packaged identity inventory. The catalogue and both views also passed the
catalogue builder, the npm tarball closure check, and the licence tripwire.
The declared core peer range `>=0.37.0 <0.39.0` had no version available
from the npm registry at validation time.
