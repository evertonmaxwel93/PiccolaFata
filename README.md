# 🧚🏻‍♀️ Piccola Fata | Papelaria • Presentes

> **Sonhe • Planeje • Crie** — *Um mundo de magia em cada detalhe*  
> 🎀 Papelaria • Presentes | 📦 Entregamos em todo RJ | 💌 WhatsApp: **(21) 98331-9142**

Site oficial gratuito hospedado via **GitHub Pages** para a **Piccola Fata | Papelaria**:  
🌐 **Acesse online:** [https://evertonmaxwel93.github.io/PiccolaFata/](https://evertonmaxwel93.github.io/PiccolaFata/)

---

## ✨ Destaques do Projeto

- **Identidade Visual Fiel à Marca**: Paleta extraída diretamente do logotipo oficial (`#FCF1EF` Blush Fada, `#4E2418` Cacau Piccola, `#C43664` Rosa Fata acessível WCAG AA+, `#D4A054` Dourado Varinha Mágica) com tipografia editorial *Fraunces* + *Plus Jakarta Sans*.
- **Vitrine Encantada Interativa**: Filtro instantâneo por categorias (*Cadernos & Planners*, *Canetas & Escrita*, *Adesivos & Washis*, *Estojos & Organização*, *Kits & Presentes*) e busca inteligente insensível a acentos.
- **Sacolinha Mágica de Pedidos**: Adicione itens da vitrine, ajuste quantidades (`1` a `99`), persista escolhas localmente com fallback seguro e envie tudo formatado diretamente para o WhatsApp `(21) 98331-9142`.
- **Montador de Kit Mágico (`Monte seu Kit`)**: Configurador passo a passo de ocasião, paleta de cores, itens desejados, faixa de investimento, região de entrega no RJ e recadinho/dedicatória com resumo em tempo real.
- **SEO Local RJ & Acessibilidade**: Dados estruturados Schema.org (`Store`), Open Graph para pré-visualização no WhatsApp/Instagram, navegação completa por teclado, atributos ARIA e suporte a `prefers-reduced-motion`.

---

## 📂 Estrutura de Arquivos

```text
PiccolaFata/
├── index.html          # Estrutura semântica, SEO Local RJ e vitrine progressiva
├── style.css           # Design system responsivo (mobile-first) e acessível
├── app.js              # Lógica da Vitrine, Sacolinha e Montador de Kit Mágico
├── .nojekyll           # Otimização de entrega estática no GitHub Pages
├── assets/
│   └── images/         # Logotipo oficial, banner Open Graph (1200x630) e 6 fotos otimizadas
└── tests/
    ├── site.test.mjs   # Testes unitários, SEO, ARIA e validação estática (Node Test Runner)
    └── browser-e2e.mjs # Suíte E2E em Chromium headless (overflow, foco, contraste WCAG, XSS)
```

---

## 🧪 Como Executar e Testar Localmente

Não há dependências externas pesadas nem etapa de build obrigatória.

1. **Abrir o site localmente:** basta abrir `index.html` no navegador ou servir a pasta com qualquer servidor estático.
2. **Executar os testes automatizados (Node.js 20+ e Chrome/Edge local para E2E):**
   ```bash
   node --test tests/site.test.mjs tests/browser-e2e.mjs
   ```
