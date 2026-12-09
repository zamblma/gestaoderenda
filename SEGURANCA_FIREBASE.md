# Guia Rápido de Segurança Firebase — Aureon

Este projeto foi reforçado no frontend (validação de senha forte, verificação de e-mail, recuperação de senha, bloqueio por inatividade, limpeza de sessão no logout, remoção de segredos do `localStorage` e correção de XSS), **mas a proteção real dos dados na nuvem depende da configuração no Console do Firebase**.

Siga estes 4 passos (leva cerca de 3 minutos):

## 1. Publicar as Regras do Firestore (`firestore.rules`)
1. Acesse o [Firebase Console](https://console.firebase.google.com/) e abra o projeto `projetoderenda-9a4f1`.
2. Vá em **Firestore Database → Regras (Rules)**.
3. Copie todo o conteúdo do arquivo [`firestore.rules`](./firestore.rules) e cole lá.
4. Clique em **Publicar**.

> **O que isso garante:** cada amigo só consegue ler, criar, editar e excluir os dados dentro do seu próprio `users/{uid}`. Ninguém — nem outro usuário autenticado — consegue ver os dados financeiros de outra pessoa.

## 2. (Opcional) Restringir o App Apenas para Amigos Convidados
Se quiser impedir que desconhecidos criem conta e gravem dados no seu banco:
1. No arquivo `firestore.rules`, descomente a função `isAllowedFriend()` e coloque os e-mails permitidos.
2. Atualize `isAllowedUser(userId)` para:
   ```
   return isOwner(userId) && hasVerifiedEmail() && isAllowedFriend();
   ```
3. Publique novamente as regras.

## 3. Restringir a API Key ao Seu Domínio (Google Cloud)
A `apiKey` do Firebase em apps web é pública por padrão, mas você deve restringi-la para evitar uso indevido da cota:
1. Acesse **Google Cloud Console → APIs e Serviços → Credenciais**.
2. Clique na chave de API Web do projeto.
3. Em **Restrições de aplicativo**, selecione **Sites (HTTP referrers)** e adicione apenas os domínios onde o Aureon será hospedado (ex.: `https://seudominio.com/*`, `https://projetoderenda-9a4f1.web.app/*`, e `http://localhost:*/*` se testar localmente).
4. Salve.

## 4. Proteção de Autenticação no Firebase Console
1. Vá em **Authentication → Settings → User actions**.
2. Ative **Email enumeration protection** (evita que descubram quais e-mails estão cadastrados).
3. Em **Authentication → Templates**, revise os modelos de e-mail de **Verificação de endereço** e **Redefinição de senha** (você pode traduzir o título para `Aureon`).
4. Hospede o site sempre em **HTTPS** (Firebase Hosting, Vercel, Netlify ou Cloudflare Pages).
