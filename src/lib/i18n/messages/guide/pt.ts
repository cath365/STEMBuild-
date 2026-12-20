// Português (norma europeia). Primeira versão do programador: a rever por um falante nativo antes de uma utilização alargada.
// Os nomes dos menus e botões ficam em inglês: são os dos painéis.
import type { Messages } from "../en";

export const guidePt: Pick<Messages, "quickStart" | "contact"> = {
  quickStart: {
    metaTitle: "Guia de início rápido para escolas",
    metaDescription: "Ponha o STEMBuild a funcionar na sua escola numa tarde: registar a escola, convidar os professores, criar turmas, imprimir cartões de acesso e dar a primeira lição.",
    eyebrow: "Guia de início rápido · Para imprimir",
    title: "O STEMBuild na sua escola, passo a passo",
    lead: "Uma parte para o administrador da escola, uma para os professores, e o que dizer aos alunos. Cada passo indica o menu e o botão a usar.",
    print: "Imprimir este guia",
    link: "Guia de início rápido",
    englishMenus: "Os painéis estão em inglês, por isso os nomes dos menus e botões aparecem em inglês, a negrito.",
    adminTitle: "Para o administrador da escola",
    adminLead: "Quem regista a escola passa a ser o seu administrador no STEMBuild.",
    admin: [
      "Registar a escola", "Preencha o formulário [Registe a sua escola](/register-school). Verificamos cada pedido, normalmente em 2 dias úteis, e contactamo-lo pelo número de telefone que indicar.",
      "Iniciar sessão", "Depois da aprovação, inicie sessão na [página de início de sessão](/login) com o e-mail e a palavra-passe que escolheu no formulário.",
      "Convidar os professores", "Abra **Users**, depois **Invite a teacher** → **Create invitation link**. Envie a cada professor o seu próprio link (por WhatsApp, por exemplo). Um link só funciona uma vez e expira ao fim de 7 dias; o professor escolhe a sua palavra-passe.",
      "Palavras-passe esquecidas", "Abra **Users**, escolha a pessoa, depois **Create reset link**. O link só funciona uma vez, durante 24 horas.",
      "Quando alguém sai", "Abra **Users**, escolha a pessoa, depois **Disable account** ou apague a conta. **Download their data (JSON)** dá a um encarregado de educação uma cópia do que o STEMBuild guarda.",
    ],
    teacherTitle: "Para os professores",
    teacherLead: "Conte com cerca de 30 minutos antes da primeira lição.",
    teacher: [
      "Criar a sua conta", "Abra o link de convite do administrador da escola e escolha uma palavra-passe com pelo menos 12 caracteres.",
      "Criar uma turma", "Abra **Classes** e carregue em **Create class**.",
      "Juntar os alunos", "O mais fácil para alunos novos: na turma, use **Add pupils without email**. Escreva os nomes dos alunos, um por linha, carregue em **Add pupils** e depois em **Print login cards**. As palavras-passe só aparecem uma vez, por isso imprima antes de sair da página. Alunos mais velhos com e-mail podem, em vez disso, entrar com o código da turma em **Let learners join** (**New code** muda-o).",
      "Atribuir trabalho", "Na turma, use **Assign lesson** (e **Assign project** se for preciso), com data de entrega se quiser. Confirme que a lição corresponde à placa dos seus kits.",
      "Antes da lição", "Peça aos alunos que iniciem sessão em cada aparelho, abram a lição atribuída e carreguem em **Download lesson**, para funcionar sem internet. Verifique os kits: todas as peças, baterias carregadas.",
      "Depois da lição", "Abra **Reviews**: veja a fotografia, o código e as notas de cada aluno, preencha a grelha, e dê feedback ou peça uma nova versão.",
      "Aluno esqueceu-se da palavra-passe", "Na turma, encontre o aluno em **Learners** e carregue em **New password**, depois em **Print card**.",
    ],
    pupilsTitle: "O que dizer aos alunos",
    pupils: [
      "Inicia sessão com o nome de utilizador e a palavra-passe do teu cartão. Guarda o cartão só para ti, como uma chave.",
      "Num computador ou telemóvel partilhado, carrega sempre em **Sign out** quando acabares.",
      "As fotografias e ficheiros que entregas têm de ter 3,5 MB ou menos.",
      "Uma montagem que não funciona também deve ser entregue: diz com honestidade o que tentaste.",
    ],
    safetyTitle: "Regras de segurança para o trabalho prático",
    safety: [
      "Um professor verifica as ligações antes de se ligar qualquer coisa.",
      "Trabalha-se com baterias reais, motores, eletricidade da rede ou ferramentas só com um professor a supervisionar.",
      "Uma simulação que passa não prova que uma ligação real é segura.",
      "As ferramentas de instalações elétricas e de quadros elétricos servem só para aprender, até serem revistas por um eletricista certificado.",
      "Não escreva nomes nem dados pessoais nos assistentes de IA.",
    ],
    moreTitle: "Mais ajuda",
    more: [
      "O [guia do professor](/teachers) explica uma sessão prática completa.",
      "[Privacidade e segurança](/privacy) explica o que o STEMBuild guarda e como descarregar ou apagar esses dados.",
    ],
    printed: "Impresso a partir de stembuild.vercel.app/quick-start",
  },
  contact: {
    title: "Contactar o STEMBuild",
    email: "E-mail",
    whatsapp: "WhatsApp",
  },
};
