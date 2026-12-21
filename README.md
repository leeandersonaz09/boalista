# BoaLista (v2.6.5)

Aplicativo mobile offline-first em **Expo / React Native** para comparação de preços de supermercados, leitura de código de barras (EAN/UPC) e notas fiscais (NFC-e / NF-e / CF-e SAT), controle de estoque e exportação completa de relatórios.

## Funcionalidades Principais

- **Ofertas & Busca por Produto ou EAN**: comparação de preços regionais com suporte à SEFAZ-BA (*Preço da Hora*), Cosmos Bluesoft e fontes varejistas, além de endereço completo com rota direta no **Waze** ou **Google Maps**.
- **Leitor & Busca (`Scan`)**: leitura via câmera, digitação de EAN, busca e histórico — com **botão flutuante `+`** para cadastro manual rápido de produtos em qualquer sub-aba (com autopreenchimento por EAN).
- **Estoque & Catálogo EAN**: gerenciamento offline de quantidades e preços, exclusão direta na lista, comparador SEFAZ-BA, **separação `sourceName` vs `name` editável**, **sincronização automática `inventory` ↔ `customProducts` ↔ `shoplists`**, **migração idempotente dos 78 produtos conferidos**, **proteção contra substituição automática de EAN já cadastrado**, aviso de **preço zero**, vínculo de item **sem código de barras** e **botão flutuante `+`** com menu rápido (*Escanear Código* / *Cadastrar Produto*).
- **Notas Fiscais**: leitura de QR Code (com prioridade sobre código de barras 1D) e chave de 44 dígitos, parser multi-layout HTML da SEFAZ-BA (com tráfego HTTP habilitado via plugin `withCleartextTraffic` e fallback via WebView oculto).
- **Listas de Compras & Compras**: comparação entre mercados, compra dividida e compartilhamento/exportação completa.
- **Exportação sem truncamento**: geração de **Excel (`.xlsx`)** com colunas/linhas autoajustadas e tipagem correta (`t: 's'` para códigos, `#,##0.00` para moeda), **CSV UTF-8 com BOM** com escape de vírgulas/aspas, **Relatório Visual A4 (`.html`)** responsivo com `tfoot` de totais e **Backup completo (`.json`)** para Notas Fiscais, Estoque e Listas de Compras. Nomes de arquivo recebem timestamp único (`YYYY-MM-DD_HHMMSS`) e escopo padrão **Todos os registros** quando há filtros ativos.

## Como Executar

```bash
# Instalar dependências
npm install

# Executar testes lógicos (inclui SEFAZ-BA e exportações)
npm test

# Iniciar o servidor Expo
npm start

# Exportar bundle web para validação
npm run export:web
```

## Build Android (Expo / EAS ou Local)

O repositório não inclui credenciais de assinatura (`credentials/`, `*.jks`, `credentials.json`), binários (`*.apk`) nem pastas nativas geradas (`android/`, `ios/`). Os config plugins em `./plugins/` preservam a configuração necessária ao gerar o projeto nativo:

```bash
# Gerar projeto nativo Android com plugins (inclui HTTP cleartext para SEFAZ-BA)
npx expo prebuild --platform android

# Ou compilar na nuvem via EAS
eas build --platform android --profile production
```

## Licença

MIT
