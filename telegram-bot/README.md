# Bot Telegram IA

Un bot Telegram qui répond aux messages avec Claude (Anthropic).

## Installation

1. **Créer le bot** : sur Telegram, écris à [@BotFather](https://t.me/BotFather) → `/newbot` → copie le jeton.
2. **Clé API Claude** : crée-la sur https://platform.claude.com/settings/keys
3. **Configurer** :
   ```bash
   cd telegram-bot
   npm install
   cp .env.example .env   # puis colle tes deux clés dans .env
   ```
4. **Lancer** :
   ```bash
   npm start      # ou `npm run dev` pour relancer à chaque modification
   ```
   Écris ensuite à ton bot sur Telegram.

## Personnaliser

- **`prompt.txt`** : la personnalité, le ton, les infos et les consignes du bot. Redémarre après modification.
- **`.env`** :
  - `CLAUDE_MODEL` : modèle utilisé (défaut `claude-opus-5-5` ; `claude-haiku-5-5` est bien moins cher).
  - `MAX_HISTORY` : nombre de messages mémorisés par conversation.
  - `ALLOWED_USERS` : réserver le bot à certains comptes (envoie `/id` au bot pour connaître le tien).

## Commandes

- `/start` – message d'accueil
- `/reset` – effacer la mémoire de la conversation
- `/id` – afficher ton identifiant Telegram

## Hébergement

Le bot doit tourner en continu (il interroge Telegram en permanence) : un petit VPS, Railway, Render, Fly.io…
La mémoire des conversations est en RAM : elle est effacée au redémarrage.
