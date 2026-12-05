import { Redirect } from "expo-router";

// O Google devolve o login para "<esquema>:/oauthredirect". O expo-router trata esse
// link como uma rota; esta tela só absorve o link e volta para o início, evitando
// o "Unmatched Route". O resultado do login é lido pelo AuthSession em AuthGate.tsx.
export default function OAuthRedirect() {
  return <Redirect href="/" />;
}
