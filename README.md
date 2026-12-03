# Apple variety demo

A page for the COEN 330 prototypical network. Upload one photo. The kept model names one of seven varieties, or refuses the photo when it is farther away than every training apple.

The page runs in the browser. It uses the encoder and prototypes from the class project: 5 reference images per variety, learning rate 0.001, seed 42. A photo is accepted when its squared Euclidean distance to the nearest prototype is at most 6.319, the farthest training apple.

Open `index.html`, or from this directory:

```bash
python3 -m http.server 8080
```

Then visit `http://127.0.0.1:8080`. JPEG, PNG, and WebP are accepted, up to 8 MB. The Braeburn example on the page is Fruits-360 frame `Braeburn (1).jpg` (Mihai Oltean, CC BY-SA 4.0).

`model/encoder.bin` is the trained convolution encoder with each batch-norm folded into the convolution in front of it. `model/prototypes.bin` holds the seven prototype vectors.
