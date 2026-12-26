# BoaLista — Guia Completo de Arquitetura, Aprendizados e Setup para Novo PC (Antigravity Handoff)

> **Última versão compilada e verificada:** `v2.6.9` (`versionCode: 17`)  
> **Último commit em `main`:** `d8b694f`  
> **Repositório GitHub (público):** `https://github.com/leeandersonaz09/boalista.git`  
> **Data deste documento:** 2026-12-26

---

## 0. Prompt pronto para colar no outro Antigravity

```text
Você está continuando o desenvolvimento do app BoaLista (Expo React Native, offline-first).
Antes de qualquer alteração, leia o arquivo HANDOFF_ANTIGRAVITY.md na raiz do repositório
e siga rigorosamente suas regras de arquitetura, build Android, assinatura, testes e proibições.
O projeto está em v2.6.9 (versionCode 17), branch main, commit d8b694f.
```

---

## 1. Visão Geral & Estado Atual do Projeto

| Item | Valor verificado |
| --- | --- |
| Nome / Package ID | `BoaLista` / `com.boalista.mobile` |
| Versão atual | `2.6.9` (`versionCode: 17`) |
| Stack principal | Expo SDK 52 (`~52.0.0`), React Native `0.76.9`, React `18.3.1` |
| Engine JS / Arquitetura | **Hermes ON** (`hermesEnabled=true`) / **Old Architecture (`newArchEnabled=false`)** — obrigatório por `@react-native-ml-kit/text-recognition@2.0.0` |
| Node.js / npm (testado) | `v22.23.4` (LTS 20 ou 22 recomendados) / `npm 11.10.1` |
| Java (testado) | **OpenJDK 17** (`Temurin 17.0.21+9`) — **não usar JDK 21+ com Gradle 8.10.2 / AGP 8.6** |
| Gradle / AGP / Kotlin | Gradle `8.10.2` (`gradle-8.10.2-all.zip`) / AGP `8.6.0` / Kotlin `1.9.25` |
| Android SDK | `compileSdk 35`, `targetSdk 34`, `minSdk 24`, `buildTools 35.0.0` |
| NDK / CMake | `NDK 27.1.12297006` / `CMake 3.22.1` |
| Último APK de produção | `140,88 MB` (`147.723.202` bytes) — inclui modelos offline do ML Kit Text Recognition |
| Assinatura esperada | APK Signature Scheme **v2** — `CN=BoaLista, OU=Mobile, O=BoaLista, L=Sao Paulo, ST=SP, C=BR` |
| SHA-256 do certificado | `c460ddbc2bf48368c887b4cbf5aaa29e24f001d9b51797d154d976b030135ce5` |

### Histórico de releases no GitHub (`main`)

| Commit | Versão | Resumo |
| --- | --- | --- |
| `6edb567` | `v2.6.3` | Correção de exportação sem truncamento e botão flutuante `+` |
| `4511446` | `v2.6.4` | Proteção de produtos já cadastrados no estoque contra substituição automática |
| `f798035` | `v2.6.5` | Origem dos nomes truncados, separação `sourceName` vs `name`, sync catálogo e migração idempotente de 78 itens |
| `d2325c2` | `v2.6.6` | Leitura de notas fiscais SEFAZ-BA, parser XSLT multi-layout, cookie jar e modal interativo |
| `462ac54` | `v2.6.7` | Correções de layout mobile (Safe Area), DANFE PDF vetorial em JS puro e cadastro contínuo (*Cadastrar Outro*) |
| `0d3f050` | `v2.6.8` | Importar notas fiscais por foto (OCR offline ML Kit + multi-foto) e detecção de NF-e 55 mascarada |
| `d8b694f` | `v2.6.9` | Backup JSON automático somente do estoque (`boalista_estoque.json`) em pasta pública Android via SAF |

---

## 2. Arquitetura & Mapa de Arquivos

### Estrutura principal (`src/`)

- **Telas (`src/screens/`)**:
  - `DealsScreen.js` — Ofertas, busca por produto/EAN, encartes, cupons, filtro por categoria/rede e distância.
  - `CatalogBrowserScreen.js` — Navegação no catálogo de **28.231 produtos** e **116 categorias** (`src/data/apkCatalog.json`).
  - `ProductDetailScreen.js` — Detalhe do produto, comparação de preços, endereço/rota e salvar no estoque.
  - `ScannerScreen.js` — Aba central **SCAN** (câmera EAN/QR, digitação manual e FAB `+`).
  - `InventoryScreen.js` — **Estoque & Catálogo EAN** (busca, categorias, lixeira na lista, comparador SEFAZ-BA, banner de *Cadastrar Outro*, barra/modal da **Pasta JSON Automática**, exportações `.xlsx`/`.csv`/`.html`/`.json`).
  - `InvoicesScreen.js` — **Notas Fiscais** (Escâner QR/chave 44 dígitos, Conferir/Editar, Detalhe + exportação **DANFE PDF vetorial**, Exportar Excel, **Modal 5: Consulta Oficial SEFAZ interativa**, **Modal 6: Importar Nota por Foto — OCR offline**).
  - `ShopListsScreen.js` / `ShopListDetailScreen.js` / `SelectStoreScreen.js` — Listas de compras, comparação entre mercados e compra dividida.
  - `PurchasesScreen.js` / `PurchaseDetailScreen.js` — Histórico de compras.
  - `MoreScreen.js` — Sobre (`Sobre o BoaLista v2.6.9`), central de raspagem, backup/restauração JSON completo, limpeza de cache e termos.
  - `LegalViewerScreen.js` — Termos de uso e política de privacidade.
- **Serviços (`src/services/`)**:
  - `databaseService.js` — Estado offline unificado (`BOALISTA_OFFLINE_STATE_V2` no AsyncStorage + espelho SQLite `boalista_local_v2.db`). Toda mutação de estoque dispara automaticamente `scheduleInventoryAutoBackup`.
  - `catalogEngine.js` — Motor de busca, categorias, `upsertInventoryItemSafely`, `syncCatalogAndListsWithInventoryItem`, `findUnbarcodedInventoryMatch`, `getInventory`, `getInvoices`.
  - `inventoryMigrationService.js` — Migração idempotente dos 78 produtos conferidos (corrige nomes truncados, preço zerado, EAN faltante, marca e volume).
  - `inventoryAutoBackupService.js` — Espelhamento automático somente do estoque em `boalista_estoque.json` via Android `StorageAccessFramework` (SAF) com chave isolada `BOALISTA_INVENTORY_AUTOBACKUP_V1`.
  - `sefazBaService.js` — Consulta multi-fonte (`SEFAZ-BA / Preço da Hora` → `Cosmos Bluesoft` → `OpenFoodFacts`).
  - `invoiceService.js` — Validação de chave 44 dígitos (Módulo 11), `parseBrDecimal`, `buildSefazLookupUrl` (BA modelo `55` aponta para `nfenc`), parser HTML multi-layout (XSLT `Emitente.xsl`/`Totais.xsl`/`ProdutosServicos.xsl`, DANFE Desktop e **Layout D** para NF-e 55 resumida com `maskedItems: true`).
  - `invoiceOcrService.js` — OCR offline com lazy require de `@react-native-ml-kit/text-recognition`, reconstrução de linhas horizontais via `frame` (essencial para tabelas verticais de DANFE A4), parser térmico 80 mm em 2 linhas, validação matemática `qty * unitPrice ≈ total` e `mergeOcrItems` para múltiplas fotos.
  - `danfePdfService.js` — Gerador vetorial puro-JS de PDF 1.4 (`DANFE NF-e/NFC-e`) com código de barras vetorial Code128C e tabela `xref` exata em bytes (zero dependências nativas).
  - `excelExportService.js` — Exportação unificada `.xlsx`, `.csv` (UTF-8 com BOM), `.html` A4, `.pdf` (DANFE) e `.json` (estoque e backup completo).
  - `scraperService.js` — Raspagem varejista (19 provedores VTEX + 12 redes de encartes).
  - `locationService.js` — Haversine, formatação de endereço e links Waze / Google Maps.
- **Componentes (`src/components/`)**: `AddToListModal.js`, `BarcodeGraphic.js`, `PriceSourceBadge.js`, `ProductIcon.js`, `ScrapeProgressCard.js`, `StoreAddressModal.js`, `StoreBadge.js`.
- **Utilitários (`src/utils/`)**: `barcodeCrypto.js` (`normalizeBarcode`, `hashBarcodeBoaLista`), `productNameUtils.js`.
- **Plugins Expo (`plugins/`)**: `withCleartextTraffic.js` — injeta `android:usesCleartextTraffic="true"` no `AndroidManifest.xml` para consultas HTTP oficiais da SEFAZ-BA (`nfe.sefaz.ba.gov.br`).
- **Scripts (`scripts/`)**:
  - `verify_app_logic.mjs` — Suíte de **22 blocos de teste** em Node (carrega módulos reais de `src/` em memória via Babel, sem depender de emulador).
  - `extract_apk_data.py` — Script auxiliar de extração de dados de catálogo.

### Modelo de Persistência e Contratos JSON

1. **Banco principal do app:**
   - AsyncStorage key: `BOALISTA_OFFLINE_STATE_V2`
   - SQLite nativo (Android): `boalista_local_v2.db` (`app_kv`, `local_stores`, `local_prices`, `local_shoplists`, `local_purchases`, `local_coupons`, `local_invoices`, `local_inventory`)
   - Backup pré-migração: `BOALISTA_PRE_MIGRATION_BACKUP_V2`
   - **Fonte única de verdade:** `inventory` → sincroniza automaticamente → `customProducts` (recalcula `normName`) → `shoplists`.
2. **Backup JSON automático somente do estoque (`boalista_estoque.json`):**
   - Config em chave separada: `BOALISTA_INVENTORY_AUTOBACKUP_V1` (fora de `appState.settings` para evitar loops recursivos em `persistState()` e não vazar URIs SAF específicas do aparelho em backups completos).
   - Schema público `boalista.inventory.v1`:

```json
{
  "schema": "boalista.inventory.v1",
  "app": "BoaLista",
  "updatedAt": "2026-12-22T13:54:00.000Z",
  "updatedAtMs": 1797947640000,
  "summary": {
    "totalProducts": 1,
    "totalUnits": 3,
    "totalValue": 25.5
  },
  "items": [
    {
      "id": "inv_1",
      "barcode": "7894900011517",
      "name": "Refrigerante Coca-Cola 2L",
      "brand": "Coca-Cola",
      "quantity": "2L",
      "category": "Bebidas",
      "price": 8.5,
      "stockQty": 3,
      "totalValue": 25.5,
      "lowestSefazPrice": 7.99,
      "bestSefazStore": "Total Atacado",
      "bestSefazAddress": "Av. ACM, Salvador - BA",
      "imageUrl": "https://example.com/coca.png",
      "notes": "Corredor 2",
      "createdAt": "2024-12-22T09:33:20.000Z",
      "updatedAt": "2024-12-22T09:35:00.000Z"
    }
  ]
}
```

---

## 3. Instalação Completa do Ambiente em um Novo PC (Windows / PowerShell)

> Reserve **pelo menos 15–20 GB livres** no drive onde ficará o Android SDK + cache do Gradle (não use um drive quase cheio como ocorreu no `D:` do PC antigo!).

### Passo 1 — Ferramentas base
1. **Git** (`git --version`)
2. **Node.js LTS** (`v20` ou `v22` — testado com `v22.23.4`, `npm 11.10.1`). Confirme `C:\Program Files\nodejs` no `PATH`.
3. **Eclipse Temurin JDK 17** (ex.: `17.0.21+9`). Defina `JAVA_HOME` para a pasta raiz do JDK 17. **Não use JDK 21+**.

### Passo 2 — Android SDK + pacotes exatos
Instale o Android Studio (ou apenas `cmdline-tools` em `<SDK_DIR>\cmdline-tools\latest`) e instale exatamente estes componentes:

```powershell
$sdk = "C:\Android\Sdk" # ajuste para o drive com bastante espaço livre
& "$sdk\cmdline-tools\latest\bin\sdkmanager.bat" --sdk_root=$sdk --licenses
& "$sdk\cmdline-tools\latest\bin\sdkmanager.bat" --sdk_root=$sdk `
  "platform-tools" `
  "platforms;android-35" `
  "build-tools;35.0.0" `
  "ndk;27.1.12297006" `
  "cmake;3.22.1"
```

### Passo 3 — Clonar o repositório e instalar dependências
```powershell
git clone https://github.com/leeandersonaz09/boalista.git boalista-clone
cd boalista-clone
npm install
```

### Passo 4 — Transferir a Keystore de Produção (FORA do Git!)
A pasta `credentials/` e os arquivos `*.jks` / `credentials.json` são ignorados pelo `.gitignore` e **NUNCA devem ir para o GitHub**.

1. Copie `credentials\boalista-release.jks` do PC antigo (via pendrive, cabo ou gerenciador de senhas privado) para `<NOVO_PROJETO>\credentials\boalista-release.jks`.
2. **Por que isso é obrigatório:** o Android só permite atualizar o BoaLista por cima da versão já instalada no celular (preservando estoque, notas e listas!) se o novo APK for assinado com a **mesma keystore**.
3. Confirme o fingerprint da keystore antes de compilar:

```powershell
keytool -list -v -keystore .\credentials\boalista-release.jks -alias boalista
```
O SHA-256 precisa bater com:
`C4:60:DD:BC:2B:F4:83:68:C8:87:B4:CB:F5:AA:A2:9E:24:F0:01:D9:B5:17:97:D1:54:D9:76:B0:30:13:5C:E5`

*(Guarde a senha em um gerenciador de senhas; nunca grave senhas reais em arquivos `.md` ou commits.)*

### Passo 5 — Gerar `android/` no novo PC e aplicar os 4 ajustes nativos obrigatórios
A pasta `android/` é local (está no `.gitignore`). Na primeira vez no novo PC, gere-a com:

```powershell
npx expo prebuild --platform android
```

Depois aplique manualmente estes **4 ajustes** (e a partir daí **NUNCA** rode `npx expo prebuild --clean` sem reaplicá-los!):

#### 1) `android/build.gradle` — Fix obrigatório de SDK/NDK + `namespace` AGP 8.6 para ML Kit
No final do arquivo, adicione/substitua o bloco `subprojects`:

```gradle
subprojects { subproject ->
    subproject.plugins.withId("com.android.library") {
        subproject.androidComponents {
            finalizeDsl { extension ->
                extension.compileSdk = 35
                extension.buildToolsVersion = "35.0.0"
                extension.ndkVersion = "27.1.12297006"
                if (extension.namespace == null) {
                    def manifestFile = subproject.file("src/main/AndroidManifest.xml")
                    if (manifestFile.exists()) {
                        def matcher = (manifestFile.text =~ /package="([^"]+)"/)
                        if (matcher.find()) {
                            extension.namespace = matcher.group(1)
                        }
                    }
                }
            }
        }
    }
}
```
> **Por quê?** `@react-native-ml-kit/text-recognition@2.0.0` não declara `namespace` no próprio `android/build.gradle` (só `package="com.rnmlkit.textrecognition"` no `AndroidManifest.xml`). Sob Gradle 8.10.2 / AGP 8.6.0, isso quebra a configuração com `"Namespace not specified"`. Esse bloco corrige sem tocar em `node_modules/`.

#### 2) `android/gradle.properties`
Confirme estes valores:

```properties
org.gradle.jvmargs=-Xmx2048m -XX:MaxMetaspaceSize=512m
android.useAndroidX=true
android.enablePngCrunchInReleaseBuilds=true
reactNativeArchitectures=armeabi-v7a,arm64-v8a,x86,x86_64
newArchEnabled=false
hermesEnabled=true
expo.useLegacyPackaging=false
```

#### 3) `android/app/build.gradle` — Assinatura de Release + Versão
Confirme `namespace 'com.boalista.mobile'`, `applicationId 'com.boalista.mobile'`, `versionCode` e `versionName` iguais ao `app.json` (atualmente `17` e `"2.6.9"`), e configure `signingConfigs.release` usando placeholders ou variáveis de ambiente:

```gradle
    signingConfigs {
        debug {
            storeFile file('debug.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }
        release {
            storeFile file('../../credentials/boalista-release.jks')
            storePassword System.getenv('BOALISTA_STORE_PASSWORD') ?: '<SENHA_DA_KEYSTORE>'
            keyAlias 'boalista'
            keyPassword System.getenv('BOALISTA_KEY_PASSWORD') ?: '<SENHA_DA_CHAVE>'
        }
    }
    buildTypes {
        release {
            signingConfig signingConfigs.release
            shrinkResources (findProperty('android.enableShrinkResourcesInReleaseBuilds')?.toBoolean() ?: false)
            minifyEnabled enableProguardInReleaseBuilds
            proguardFiles getDefaultProguardFile("proguard-android.txt"), "proguard-rules.pro"
            crunchPngs (findProperty('android.enablePngCrunchInReleaseBuilds')?.toBoolean() ?: true)
        }
    }
```

> **Dica:** preferencialmente injete `BOALISTA_STORE_PASSWORD` e `BOALISTA_KEY_PASSWORD` no terminal em vez de gravar em texto puro.

#### 4) `android/local.properties`
Aponte para o seu SDK local (no Windows, escape `:` e `\`):

```properties
sdk.dir=C\:\\Android\\Sdk
```

---

## 4. Fluxo de Desenvolvimento, Testes, Release e Geração do APK

### Checklist de bump de versão (4 arquivos obrigatórios)
Sempre que lançar uma nova versão (ex.: `2.6.9` → `2.6.10`, `versionCode` `17` → `18`):
1. `app.json` → `expo.version` e `expo.android.versionCode`
2. `package.json` → `version`
3. `src/screens/MoreScreen.js` → texto `Sobre o BoaLista vX.Y.Z` (por volta da linha 513)
4. `android/app/build.gradle` → `versionCode` e `versionName`

### Testes obrigatórios antes de commitar ou gerar APK

```powershell
$env:Path = "C:\Program Files\nodejs;$env:Path"

# 1) Suíte principal de lógica (22 testes: catálogo, migração, SEFAZ-BA, OCR, PDF DANFE, SAF JSON)
node scripts/verify_app_logic.mjs

# 2) Validação rápida de sintaxe Babel (ajuste a lista para os arquivos editados)
node -e "const fs=require('fs'), {transformSync}=require('@babel/core'); for (const f of ['src/services/inventoryAutoBackupService.js','src/services/databaseService.js','src/services/excelExportService.js','src/screens/InventoryScreen.js']) { transformSync(fs.readFileSync(f,'utf8'), {filename:f, presets:['babel-preset-expo']}); console.log('OK:', f); }"

# 3) Export do bundle web (evita erro de import/circular/bundling no Metro)
$env:CI = "1"
$env:EXPO_NO_TELEMETRY = "1"
npx expo export --platform web --output-dir dist
```

### Auditoria de segredos e commit no GitHub

```powershell
git status -s
# Confira que NÃO há: android/, credentials/, credentials.json, *.jks, *.apk, dist/, .android_sdk/, .gradle_cache/, .gradle_tmp/
git grep --cached -E "PRIVATE KEY|keystorePassword|storePassword"
git commit -m "feat: BoaLista vX.Y.Z - descricao"
git push origin main
```

### Compilar o APK de Produção Assinado (Local / Gradle)
Isolando cache e temporários no mesmo drive com espaço livre:

```powershell
$proj = (Get-Location).Path # ex.: C:\Projetos\boalista-clone
$env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-17" # ajuste
$env:ANDROID_HOME = "C:\Android\Sdk"                        # ajuste
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:GRADLE_USER_HOME = "$proj\.gradle_cache"
$env:TEMP = "$proj\.gradle_tmp"
$env:TMP = "$proj\.gradle_tmp"
$env:GRADLE_OPTS = "-Djava.io.tmpdir=$proj\.gradle_tmp"
$env:CI = "1"
$env:EXPO_NO_TELEMETRY = "1"
$env:Path = "C:\Program Files\nodejs;$env:JAVA_HOME\bin;$env:Path"

New-Item -ItemType Directory -Force "$proj\.gradle_tmp", "$proj\.gradle_cache" | Out-Null
Set-Location "$proj\android"
.\gradlew.bat :app:assembleRelease --no-daemon
```

- **Tempo esperado:** ~9 min no primeiro build (download dos AARs do ML Kit) e ~1m30s em builds incrementais.
- **Saída:** `android\app\build\outputs\apk\release\app-release.apk`.

### Cópia intacta & verificação read-only obrigatória
**NUNCA** execute `zipalign` em modo escrita ou `apksigner sign` depois do Gradle! Apenas copie o arquivo intacto e rode verificação *read-only*:

```powershell
$src = "$proj\android\app\build\outputs\apk\release\app-release.apk"
Copy-Item -Force $src "$proj\boalista-X.Y.Z.apk"

$bt = "$env:ANDROID_HOME\build-tools\35.0.0"
$apk = "$proj\boalista-X.Y.Z.apk"

(Get-Item $apk).Length
& "$bt\zipalign.exe" -c -P 16 -v 4 $apk | Select-Object -Last 5
& "$bt\apksigner.bat" verify --verbose --print-certs $apk
& "$bt\aapt2.exe" dump badging $apk | Select-String -Pattern "^package:|^sdkVersion:|^targetSdkVersion:"
```

Resultados esperados:
- `zipalign -c -P 16 -v 4`: `Verification succesful` (exit `0`) — garante alinhamento de página 16 KB exigido pelo Android 15+.
- `apksigner verify`: `Verifies`, `Verified using v2 scheme (APK Signature Scheme v2): true`, `CN=BoaLista` (exit `0`).
- `aapt2 dump badging`: `package: name='com.boalista.mobile' versionCode='...' versionName='...'`.

### Alternativa via nuvem (EAS Build)
O projeto contém `eas.json` (`credentialsSource: "local"`, `buildType: "apk"`). Porém o build local via Gradle é gratuito, mais rápido e já está totalmente estabilizado.

---

## 5. Aprendizados Críticos, Causas Raiz e Armadilhas Resolvidas

### 5.1 "Pacote inválido" ao instalar o APK
- **Causa raiz típica:** re-executar `zipalign` ou `apksigner sign` manualmente sobre o APK já gerado/assinado pelo Gradle, divergência de assinatura v2, ou arquitetura/alinhamento quebrado em Android 14/15.
- **Solução definitiva:** deixar o próprio Gradle assinar (`signingConfigs.release`), **copiar `app-release.apk` intacto**, e validar apenas em modo leitura com `zipalign -c -P 16 -v 4` + `apksigner verify` + `aapt2 dump badging`.

### 5.2 AGP 8.6 + `@react-native-ml-kit/text-recognition@2.0.0`
- A lib usa **Old Architecture** (`NativeModules.TextRecognition`) → manter `newArchEnabled=false`.
- Não declara `namespace` no `android/build.gradle` → usar o hook `finalizeDsl` em `android/build.gradle` (Seção 3, Passo 5.1).
- **Não edite** `node_modules/@react-native-ml-kit/text-recognition/android/src/main/AndroidManifest.xml`, pois o autolinking depende do `package="com.rnmlkit.textrecognition"` lá.
- A lib inclui modelos Latin + CJK/Devanagari (`text-recognition*:16.0.1`), elevando o APK para ~141 MB. Isso é normal e 100% offline.

### 5.3 Nomes truncados no estoque e exportação
- **Descoberta:** a exportação CSV/XLSX nunca truncava nada — apenas espelhava `inventory[].name`, que já chegava abreviado da descrição da NFC-e / SEFAZ-BA.
- **Solução (`v2.6.5`):**
  - Separar `sourceName` (descrição original da API, preservada) de `name` (editável pelo usuário, com `nameEditedByUser`).
  - `inventory` é a fonte única de verdade: `saveInventoryItem` e `updateInventoryItem` sincronizam automaticamente `customProducts` (recalculando `normName`) e `shoplists`.
  - Migração idempotente (`inventoryMigrationService.js`) corrigiu 78 itens conferidos (60 nomes, 1 preço zerado, 1 EAN ausente, 76 marcas e 75 volumes).
  - Proteção contra substituição automática de EAN já cadastrado (`duplicate: true`) e alerta para preço `R$ 0,00`.

### 5.4 SEFAZ-BA NFC-e e NF-e Modelo 55
- **Bug de decimal corrigido:** `parseBrDecimal` antigo convertia `Qtde.: 2` incorretamente em `0.2`.
- **Tráfego HTTP:** `nfe.sefaz.ba.gov.br` usa HTTP em endpoints oficiais → plugin `plugins/withCleartextTraffic.js` (`android:usesCleartextTraffic="true"`).
- **Layouts suportados:** XSLT (`span.multiline`, `Valor Total da NFe`, `table.toggable`), DANFE Desktop (`.NFCDetalhe_Item*`) e Layout D para NF-e 55 resumida.
- **Nunca usar fallback fictício:** removidos itens fake (`arroz/cafe/feijao/leite`) quando o parser falha.
- **NF-e 55 mascarada (comportamento legal da SEFAZ):** sem certificado digital A1/A3, o Portal Nacional/SEFAZ exibe descrições mascaradas (`A...`, `B...`, `W...`). O app detecta `maskedItems: true`, **não** salva letras mascaradas como produtos e oferece automaticamente abrir o **OCR por Foto (Modal 6)**.
- **Roteamento:** BA (`29`) modelo `55` abre `http://nfe.sefaz.ba.gov.br/servicos/nfenc/Modulos/Geral/NFENC_consulta_chave_acesso.aspx`; outras UFs modelo `55` usam o Portal Nacional.
- **OCR de DANFE A4:** o ML Kit agrupa colunas verticais em blocos separados; `reconstructOcrLinesFromBlocks` usa `frame.top`/`left`/`height` para reconstruir linhas horizontais antes de aplicar checagem matemática `qty * unitPrice ≈ total` (ignorando NCM/CST/CFOP). Suporta múltiplas fotos (`+ Mais 1 Foto`) com deduplicação.
- **Ética/Segurança:** **nunca** tentar resolver ou contornar CAPTCHAs — o Modal 5 abre a página oficial interativa para o próprio usuário resolver se solicitado.

### 5.5 DANFE PDF Vetorial em JS Puro (`danfePdfService.js`)
- Gera PDF 1.4 sem dependências nativas (compatível com Android, Web e Node), com código de barras Code128C vetorial e paginação multipágina.
- **Armadilha de teste:** a última entrada `xref` de 20 bytes tem espaço no final (`"0000000123 00000 n \n"`); usar `.trimEnd()` quebra o offset — usar `.replace(/\n$/, '')`.

### 5.6 Backup JSON Automático via Android SAF (`inventoryAutoBackupService.js`)
- Usa `StorageAccessFramework` já embutido no `expo-file-system` (zero lib nova) com permissão persistente (`takePersistableUriPermission`).
- **Limitação do Android 11+:** o seletor não libera a raiz de `Download/`, mas libera subpastas (ex.: `Documentos/BoaLista` ou `Download/BoaLista`).
- **Bug crítico do Android SAF:** `openOutputStream(uri)` em modo `"w"` **não trunca** o arquivo existente; quando o estoque diminui, bytes antigos sobram no final e corrompem o JSON! Solução: listar → apagar URIs correspondentes → `createFileAsync(dirUri, 'boalista_estoque', 'application/json')` (**sem `.json`**, senão vira `.json.json`!) → gravar UTF-8. Fallback com *space padding* caso `deleteAsync` falhe por motivo não relacionado a permissão.
- **Concorrência:** `debounce` de 350 ms + fila *single-flight* (`writeQueue`) para toques rápidos em `+`/`-`.

### 5.7 UI Mobile & Safe Area
- Em `InvoicesScreen.js`, não colocar botões largos demais no header verde para não cortar `Exportar` em telas estreitas.
- Todos os modais usam `useSafeAreaInsets` (`modalBottomPad = Math.max(20, insets.bottom + 12)`), rodapé fixo fora do `ScrollView` e `KeyboardAvoidingView`.
- No scanner do estoque (`InventoryScreen.js`), ocultar o retículo da câmera quando `scanResult` está aberto (`active={!scanResult && !manualCodeVisible}`) e oferecer fluxo contínuo **Cadastrar Outro**.

### 5.8 Windows / PowerShell / Metro / Node Tests
- No **PowerShell 5**, use `;` (nunca `&&`).
- Se `node` não estiver no `PATH` do shell filho, prefixe `$env:Path = "C:\Program Files\nodejs;$env:Path"`.
- Se `npx expo export --platform web` travar no Metro, passe `$env:CI = "1"` e `$env:EXPO_NO_TELEMETRY = "1"` com `TEMP`/`TMP` em pasta gravável com espaço.
- Módulos nativos (`@react-native-ml-kit/text-recognition`, `expo-sqlite`, `expo-file-system`, `AsyncStorage`) usam `require()` *lazy* dentro de `try/catch` nos serviços para que `node scripts/verify_app_logic.mjs` e o bundle web rodem sem erros.
- **Cuidado com `edit_file`:** linhas curtas e repetidas (ex.: `setFormVisible(false);`) podem casar em mais de um lugar; sempre inclua contexto suficiente no `Target`.

---

## 6. Regras de Ouro & Proibições para o Próximo Antigravity

1. **NUNCA** rode `npx expo prebuild --clean` em uma pasta `android/` já configurada sem reaplicar os 4 ajustes da Seção 3 (Passo 5).
2. **NUNCA** rode `zipalign` (escrita) ou `apksigner sign` depois do Gradle gerar `app-release.apk`.
3. **NUNCA** commite `credentials/`, `credentials.json`, `*.jks`, `*.keystore`, `*.apk`, `*.aab`, `android/`, `ios/`, `dist/`, `.android_sdk/`, `.gradle_cache/`, `.gradle_tmp/` ou `assets/db/boalista_original.db`.
4. **NUNCA** mude `newArchEnabled=false` para `true` enquanto `@react-native-ml-kit/text-recognition@2.0.0` estiver em uso.
5. **NUNCA** tente contornar CAPTCHAs ou criar dados falsos de nota fiscal quando a SEFAZ bloquear.
6. **SEMPRE** rode `node scripts/verify_app_logic.mjs`, faça auditoria de segredos antes de `git push` e valide o APK final com `zipalign -c -P 16 -v 4`, `apksigner verify --verbose --print-certs` e `aapt2 dump badging`.
7. **SEMPRE** mantenha o backup automático (`inventoryAutoBackupService.js`) fora de `appState.settings` e preserve `credentials/boalista-release.jks` em local seguro.
