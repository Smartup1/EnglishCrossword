// Registra, além do esquema do app, o esquema "reverso" do Client ID Android do Google
// (com.googleusercontent.apps.<id>), exigido pelo Google para devolver o login ao app.
module.exports = ({ config }) => {
  const clientId = process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID;
  const schemes = [config.scheme ?? "englishcrossword"];
  if (clientId) {
    schemes.push(`com.googleusercontent.apps.${clientId.replace(".apps.googleusercontent.com", "")}`);
  }
  return { ...config, scheme: schemes };
};
