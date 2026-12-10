# Merge PDF

Application web responsive pour réorganiser, pivoter, fusionner et compresser des PDF dans le navigateur. Les fichiers ne sont jamais envoyés à un serveur.

## Démarrage local

Prérequis : Node.js 20 ou plus récent et npm.

```bash
npm install
npm run build
npm run dev
```

Ouvrez l’adresse locale affichée par Vite (généralement `http://localhost:5173`). Pour créer et servir la version de production :

```bash
npm run build
npm run preview
```

## Utilisation

1. Sélectionnez ou déposez un ou plusieurs fichiers PDF.
2. Choisissez **Fusionner** pour réorganiser les cartes, trier par nom, pivoter les pages ou retirer un fichier, puis cliquez sur **Fusionner PDF**.
3. Choisissez **Compresser** pour traiter chaque PDF séparément. Les modes **Qualité image** et **Réduction visée** conservent les pages vectorielles sans images. Les pages avec images sont rendues en haute résolution : PNG sans perte pour les pages avec beaucoup de texte, JPEG réglable pour les pages surtout image. Le texte d’une page rendue en image n’est plus sélectionnable. La réduction visée est une estimation, pas une garantie. **Conserver le texte** préserve toutes les pages et peut peu réduire la taille.
4. Téléchargez les fichiers compressés depuis les liens affichés avec leur taille avant/après.

Les aperçus et le nombre de pages sont générés avec `pdfjs-dist`. `pdf-lib` assemble les pages dans le navigateur et conserve leur contenu vectoriel pendant la fusion. Le flux de copie de pages de pdf-lib ne préserve pas les signets/outline des PDF source.
