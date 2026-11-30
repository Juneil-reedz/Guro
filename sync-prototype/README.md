# Guro local sync pilot

This command-line prototype uses Node.js 24 and two separate SQLite databases. Use sample work for the pilot. The existing Guro apps do not participate in this test.

## Pair two computers on one private network

1. Copy this folder to both computers. Use the teacher computer's current LAN IP in the teacher certificate and both configurations. Replace `192.168.1.20` in the examples.
2. Use OpenSSL to generate each computer's key and certificate on that computer. Set `-days` to the planned pilot duration. Keep each `.key` file on its own computer.

   ```powershell
   # Teacher computer
   openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 30 -subj /CN=teacher -addext subjectAltName=IP:192.168.1.20 -keyout teacher.key -out teacher.pem
   # Student computer
   openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 30 -subj /CN=student -keyout student.key -out student.pem
   ```

3. Exchange the public `.pem` files in person or over a channel where you can verify the sender. Save these configurations alongside the certificates.

   `teacher.json`

   ```json
   {
     "deviceId": "teacher", "database": "teacher.db",
     "cert": "teacher.pem", "key": "teacher.key",
     "listenHost": "192.168.1.20", "listenPort": 8443,
     "peers": [{ "deviceId": "student", "cert": "student.pem" }]
   }
   ```

   `student.json`

   ```json
   {
     "deviceId": "student", "database": "student.db",
     "cert": "student.pem", "key": "student.key",
     "peers": [{ "deviceId": "teacher", "cert": "teacher.pem", "host": "192.168.1.20", "port": 8443 }]
   }
   ```

## Test offline delivery

With the teacher offline, run the first two commands on the student computer. The status should show `delivered: 0` for the queued submission. Restarting the student computer is optional.

```powershell
node peer.mjs student.json queue teacher 'Sample homework' sample.txt
node peer.mjs student.json status
```

Start the teacher listener on the private network. If Windows prompts for firewall access, allow it on the private network used for the pilot.

```powershell
node peer.mjs teacher.json serve
```

Return to the student computer and run both commands. The status should show `delivered: 1`. On the teacher computer, run `node peer.mjs teacher.json status` in a second terminal to see the received submission ID.

```powershell
node peer.mjs student.json sync teacher
node peer.mjs student.json status
```

Certificate exchange, endpoint configuration, and sync are manual. The wire limit is 16 MiB per submission including metadata and encoded attachment. Encrypted database backup is available through `backup.mjs` and is exercised by the test suite.

## Review submissions in Guro Desktop

Build and run the teacher app from this development source. Open **Local inbox** in the sidebar, choose the receiver's `teacher.db`, and refresh after students sync. The inbox displays submission text and lets you save a copy of an attachment as a new file. Keep the pilot receiver running separately when you want to accept submissions. The inbox uses its own local database, outside the app's cloud-sync collections.

Run `node --test *.test.mjs` with OpenSSL available. On Windows, you can set `GURO_OPENSSL` to the full path of a native OpenSSL executable. Set `GURO_TEST_IPC=1` to run the TLS test over a local socket or Windows named pipe.
