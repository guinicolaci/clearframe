# Clearframe

**Limpador e otimizador transparente, open source e 100% offline para Windows 10/11 — com foco no público gamer e notebooks antigos.**

O Clearframe nasce com uma regra simples: **nada de placebo, nada de botões falsos e nada alterado sem você ver antes.** Não prometemos "FPS mágico", não limpamos Registro, não usamos "limpadores de RAM" e nunca desativamos o Windows Defender ou o Windows Update.

---

> [!WARNING]
> **Aviso de Segurança e Boas Práticas**
> - Todo fluxo de limpeza opera em **Modo Simulação (Dry-Run)** por padrão: nenhum arquivo é apagado antes de você revisar os caminhos exatos e o total em GB.
> - **Falsos positivos de antivírus:** aplicativos desktop que leem discos e chamam comandos oficiais do Windows (`powercfg`, `winget`, `DISM`) podem disparar alertas heurísticos quando não assinados com certificado EV. Por isso o código é 100% aberto, auditável e sem acesso à internet/telemetria.
> - Antes de remover apps nativos ou alterar serviços, o Clearframe tenta criar um **Ponto de Restauração do Windows** automático e salva backup local das chaves originais.

---

## Principais Funcionalidades

### 1. Limpeza Segura com Classificação de Risco e Dry-Run
- **Sistema:** `%TEMP%`, `C:\Windows\Temp`, cache do Windows Update (`SoftwareDistribution\Download`), cache de miniaturas (`thumbcache_*.db`), logs antigos e instaladores antigos em Downloads (+30 dias → Lixeira).
- **Jogos & GPU:** DirectX Shader Cache (`D3DSCache`), NVIDIA (`DXCache`/`GLCache`/`ComputeCache`) e AMD (`DxCache`/`GLCache`), com aviso honesto sobre recompilação de shaders no primeiro carregamento.
- **Launchers & Crash Dumps:** logs e caches web de Steam, Epic, Riot Client (sem nunca tocar no Vanguard) e Battle.net; `CrashDumps`, `Minidump` e `MEMORY.DMP`.
- **Dev (opcional, desligado por padrão):** caches de `npm`, `pip`, VS Code e aviso seguro para Docker (`docker system prune`).
- **Classificação de risco em todo item:**
  - 🟢 **Seguro:** caches/temporários regenerados pelo Windows ou pelos jogos.
  - 🟡 **Atenção:** requer revisão manual e vai para a **Lixeira do Windows** (recuperável).
  - 🔴 **Crítico / Protegido:** bloqueado pela denylist inviolável (nunca entra em exclusão em massa).

### 2. Mapa de Disco
- Escolha qualquer unidade (`C:\`, `D:\`) ou pasta específica.
- Varredura rápida e paralela em Rust usando a API nativa do Windows (`FindFirstFileExW` + `FIND_FIRST_EX_LARGE_FETCH` + Rayon) com cálculo por pasta, barra de progresso e cancelamento em tempo real (ignora links simbólicos e NTFS junctions).
- **Treemap proporcional à esquerda** (`<canvas>` squarified colorido por tipo de arquivo, com zoom por duplo clique e breadcrumb).
- **Árvore virtualizada à direita** ordenada pelas pastas mais pesadas, com seleção sincronizada com o treemap.
- Ações por item: **Abrir no Explorer**, **Copiar caminho**, **"Posso apagar isso?"** (explicação em linguagem simples + risco) e **Enviar para a Lixeira** (bloqueado em itens protegidos).

### 3. Inicialização, Processos e "Liberar RAM"
- Gerencia itens de inicialização (*Startup*) via `StartupApproved` oficial do Windows (totalmente reversível).
- Lista processos ordenados por consumo real de RAM/CPU e programas instalados pesados.
- **Liberar RAM (no Dashboard):** escolha manualmente os apps abertos em segundo plano que deseja encerrar, com proteção total a anti-cheats (`Vanguard`, `EasyAntiCheat`, `BattlEye`, `FACEIT`) e processos do sistema.

### 4. Aplicativos Nativos (com Reinstalação)
- Remove apps pré-instalados usando apenas métodos oficiais (`winget uninstall` / `Remove-AppxPackage`).
- **Guarda do OneDrive:** detecta automaticamente se `Documentos`, `Área de Trabalho` ou `Imagens` estão redirecionados para dentro do OneDrive e exibe aviso detalhado (com opção explícita de **"Desinstalar mesmo assim"** mediante confirmação de risco).
- **Aviso para quem joga (Xbox):** alerta jogadores de Game Pass, Microsoft Store e CPUs Ryzen X3D antes de remover App Xbox / Game Bar.
- **Histórico & Reinstalar:** todo app removido fica registrado localmente com comando exato e botão **"Reinstalar"** via `winget` ou Microsoft Store.

### 5. Plano de Energia, Game Mode / HAGS e Aparência do Windows
- Alterna planos via `powercfg` mantendo **Equilibrado** como padrão recomendado e detectando a geração da CPU.
- Aviso transparente sobre **Alto Desempenho** (clock sempre alto = mais calor e energia; útil apenas em CPUs mais antigas).
- Status real de **Game Mode** e **HAGS** com explicações neutras.
- **Janela Aparência e Desempenho:** perfis *Melhor desempenho*, *Equilibrado (recomendado)*, *Melhor qualidade* e *Personalizado*, com pré-visualização, backup automático e botão **Restaurar padrão**.

### 6. Saúde e Hardware (Zero Placebo)
- Diagnóstico de gargalo real: detecta HDD vs SSD, RAM ≤ 8 GB, disco < 15% livre, pagefile (nunca sugere desativar), temperatura ACPI, saúde da bateria (`powercfg /batteryreport`) e antivírus duplicados.
- **SSD:** bloqueia desfragmentação e permite apenas **TRIM** (`defrag /L`).
- **HDD:** permite desativar `Windows Search` e `SysMain` com reversão e destaca que trocar para SSD é o maior ganho real.
- **Controle Térmico:** limita estado máximo da CPU em `99%` (desativa turbo agressivo para reduzir calor) e sugere limpeza física / pasta térmica quando há superaquecimento.
- Execução oficial com saída ao vivo de **`sfc /scannow`** e **`DISM /Online /Cleanup-Image /RestoreHealth`**.
- Links apenas para páginas oficiais de drivers (NVIDIA, AMD, Intel) — sem instaladores automáticos.

---

## Segurança e Arquitetura

- **Zero caminhos arbitrários do frontend:** o React nunca envia um caminho para apagar. Todo fluxo usa planos Dry-Run (`planId` com expiração de 15 minutos) gerados, armazenados e revalidados no backend Rust.
- **Denylist inviolável com testes unitários:** protege `System32`, `SysWOW64`, `WinSxS`, `Windows Defender`, anti-cheats (`Vanguard`, `EAC`, `BattlEye`), saves de jogos (`Saved Games`, `Steam\userdata`, `My Games`, `.sav`) e raízes de perfil.
- **Proteção contra path traversal e symlinks:** caminhos com `..` são rejeitados e *reparse points* / NTFS junctions nunca são seguidos.
- **100% Offline:** CSP restrita (`default-src 'self'`), permissões Tauri mínimas (`core:default`) e zero telemetria.
- **Auditoria local:** todas as simulações e execuções ficam registradas em `%LOCALAPPDATA%\Clearframe\audit.jsonl`.

## Stack

- **Desktop:** [Tauri 2](https://v2.tauri.app/) (usa o WebView2 nativo do Windows — executável leve e baixo uso de RAM)
- **Backend:** Rust (`jwalk`, `sysinfo`, `trash`, `winreg`, `windows-sys`, `tokio`, `serde`)
- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Framer Motion (`motion`), `d3-hierarchy`, TanStack Query, TanStack Virtual, `i18next` (PT-BR / EN)

## Como compilar localmente

Pré-requisitos no Windows 10/11:
- Node.js 20+
- Rust (`rustup`, toolchain `x86_64-pc-windows-msvc`)
- Visual Studio 2022 Build Tools (Desktop development with C++)

```powershell
# Instalar dependências do frontend
npm install

# Rodar testes e linter do backend Rust
cd src-tauri
cargo test
cargo clippy --all-targets -- -D warnings
cd ..

# Build do frontend
npm run build

# Gerar executável (.exe) e instalador NSIS
npm run tauri build
```

Os executáveis finais são gerados em:
- Standalone: `src-tauri/target/release/clearframe.exe`
- Instalador Windows: `src-tauri/target/release/bundle/nsis/`

## Capturas de tela

> Em breve: adicione capturas das telas Dashboard, Limpeza Dry-Run, Analisador WinDirStat e Módulo Notebook Antigo em `docs/screenshots/`.

## Licença

Distribuído sob a licença [MIT](./LICENSE).
