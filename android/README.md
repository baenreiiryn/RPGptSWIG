# OracleRPG Android

O APK usa a interface web publicada em `https://oraclerpg.vercel.app`, mas executa o
runtime de Sign in with ChatGPT **dentro do próprio processo Android**.

## Mestres IA: ChatGPT ou Gemma embarcado

Em Configurações → Provedor e modelo do Mestre IA, escolha **ChatGPT (online)** ou
**Gemma (no dispositivo)**. O provedor e o modelo ficam salvos no dispositivo.
Não existe fallback para GPT: as requisições locais usam somente o runtime Android
LiteRT-LM, sem credenciais de conta ou envio do prompt à internet.

Os modelos Gemma 4 E2B-IT (2,59 GB, 8 GB RAM recomendados) e E4B-IT (3,66 GB,
12 GB RAM recomendados) são baixados sob confirmação de repositórios
`litert-community` com revisões fixas e verificação SHA-256. O APK não embute os
pesos. Pode-se liberar a memória ou remover o arquivo nas configurações.
O processamento padrão tenta GPU e, se a inicialização falhar, CPU; há opção
CPU manual, e contextos 4K, 8K (padrão) e 16K. A execução de ferramentas continua
no motor de regras web, não no modelo. O modo local reduz o contexto narrativo e
não faz buscas automáticas na web. Qualidade e desempenho variam por aparelho.

Para jogar sem internet, com o APK atualizado, baixe o modelo e selecione
**Preparar interface offline** ainda conectado. A interface e o texto do
compêndio são armazenados no cache; arte já visitada pode estar disponível,
mas sincronização de campanhas, novos downloads e GPT exigem conexão.

## ChatGPT

- servidor loopback local: `127.0.0.1:31415`;
- `dynamic_agent_client` no primeiro login;
- OAuth Authorization Code + PKCE no navegador do sistema;
- ID token validado com JWKS da OpenAI;
- credenciais criptografadas pelo Android Keystore;
- tokens nunca são enviados ao Vercel ou Neon;
- `/v1/models` e `/v1/responses` são chamados diretamente pelo aparelho.

## Atualização

Ao iniciar, o app consulta:

`https://api.github.com/repos/baenreiiryn/RPGptSWIG/releases/latest`

O bridge nativo Android aceita como origem principal o mesmo `BuildConfig.ORACLE_URL`
usado pelo WebView. Assim, trocar o domínio hospedado do SWIG não exige manter uma
segunda allowlist manual e evita falsos avisos de "Oracle Bridge necessário".

Builds futuros de release usam uma faixa de `versionCode` própria (300000+) para que usuários
migrados do repositório antigo continuem recebendo atualizações sem o Android interpretar
os APKs do novo repositório como downgrade.

Se o `tag_name` for mais novo que `BuildConfig.VERSION_NAME`, o usuário recebe um diálogo.
Ao aceitar:

1. o APK do Release é baixado;
2. se necessário, o Android pede autorização para instalar apps desta fonte;
3. o instalador do sistema é aberto para confirmar a atualização.

Todos os releases precisam usar a mesma chave de assinatura. **Enquanto o APK está em fase
de teste**, o repositório contém uma chave de desenvolvimento pública em
`.github/oraclerpg-test.jks.b64`. Ela existe apenas para permitir instalar um build de teste
por cima do anterior.

Antes de distribuir o OracleRPG como release definitivo, essa chave deve ser substituída por
uma chave privada de produção guardada em GitHub Secrets. A troca de assinatura exigirá
desinstalar uma vez os APKs de teste.

## Release

Crie uma tag:

```bash
git tag v0.2.1
git push origin v0.2.1
```

O GitHub Actions compila, assina, cria o Release e publica o APK + SHA-256.
