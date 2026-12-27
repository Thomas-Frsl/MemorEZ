# Sécurité

Ne pas inclure de données personnelles, sauvegardes, jetons de session ou clés Supabase privilégiées dans les signalements. Le projet utilise la clé publique Supabase et les politiques RLS ; le code client n’est pas une frontière de sécurité.

Le stockage local n’est pas chiffré par MemorEZ. Utiliser un profil de navigateur et une origine HTTPS de confiance. La synchronisation nécessite un backend correctement configuré.

En cas de vulnérabilité, préférer le signalement privé GitHub si le dépôt l’a activé, plutôt qu’une issue publique contenant une preuve exploitable ou des données privées.
