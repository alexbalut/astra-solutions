# Apple variety demo

A page for the COEN 330 prototypical network. Upload one photo. The kept model names one of seven varieties, or refuses the photo when it is farther away than every training apple.

The page is the upload form. Scoring is done by the class FastAPI server, the same process that runs the kept prototypical network: 5 reference images per variety, learning rate 0.001, seed 42. A photo is accepted when its squared Euclidean distance to the nearest prototype is at most 6.319, the farthest training apple. The page posts the photo to `/api/predict`, and the host forwards that request to the Python server. The photo is not stored.

Open `index.html`, or from this directory:

```bash
python3 -m http.server 8080
```

Then visit `http://127.0.0.1:8080`. The page needs the class server reachable at `/api/predict`. On a phone, **Take a photo** opens the rear camera. Large phone photos are resized and saved as JPEG in the browser before they are sent. JPEG, PNG, and WebP up to 16 MB are accepted. The Braeburn example on the page is Fruits-360 frame `Braeburn (1).jpg` (Mihai Oltean, CC BY-SA 4.0).

The public site forwards `/api/health`, `/api/varieties`, and `/api/predict` to `https://aide-luckily-obedient.ngrok-free.dev`. That address is set in `functions/api/[[path]].js`.
