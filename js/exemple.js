// Les exemples proposés sur l'accueil quand il n'y a encore aucun projet : un petit projet de départ par langage.
// Les titres et les descriptions affichés sont dans les textes (accueil.exemplesListe), avec les mêmes identifiants.
//
// Le contenu des exemples (commentaires, messages, noms de variables, README) suit la langue de l'interface :
// les modèles ci-dessous contiennent des repères « clé » (ou « clé argument ») remplacés par les mots de MOTS[langue].

const MOTS = {
  fr: {
    lang: 'fr', excl: ' !', bonjour: 'Bonjour', nom: 'nom', noms: 'noms', salut: 'salut', Salut: 'Salut', presenter: 'presenter', gens: 'gens', Personne: 'Personne', a: 'a', ans: 'ans',
    petit: (x) => `Un petit programme ${x}.`,
    petitScript: (x) => `Un petit script ${x}.`,
    sep: ' :',
    exemple: (x) => `Exemple ${x}`,
    invitation: 'Un petit projet d\'exemple. Modifie-le, ou crée le tien.',
    lancer: 'Pour le lancer sur ton ordinateur',
    puis: 'puis',
    siteTitre: 'Mon site', siteTexte: 'Ma première page, dans DevStation IDE.', siteLog: 'Bonjour depuis DevStation IDE',
    tsNote: 'Un petit programme TypeScript : les types sont vérifiés avant de lancer.',
    nomSite: 'mon-site', prefixeNom: 'exemple',
  },
  en: {
    lang: 'en', excl: '!', bonjour: 'Hello', nom: 'name', noms: 'names', salut: 'greet', Salut: 'Greet', presenter: 'present', gens: 'people', Personne: 'Person', a: 'is', ans: 'years old',
    petit: (x) => `A small ${x} program.`,
    petitScript: (x) => `A small ${x} script.`,
    sep: ':',
    exemple: (x) => `${x} example`,
    invitation: 'A small example project. Edit it, or create your own.',
    lancer: 'To run it on your computer',
    puis: 'then',
    siteTitre: 'My site', siteTexte: 'My first page, in DevStation IDE.', siteLog: 'Hello from DevStation IDE',
    tsNote: 'A small TypeScript program: types are checked before running.',
    nomSite: 'my-site', prefixeNom: 'example',
  },
};

/** Remplace les repères « clé » et « clé argument » d'un modèle par les mots de la langue. */
function remplir(modele, L) {
  return modele.replace(/«(\w+)(?: ([^»]+))?»/g, (_, cle, argument) => {
    const v = L[cle];
    if (v === undefined) throw new Error(`exemple : repère inconnu « ${cle} »`);
    return typeof v === 'function' ? v(argument) : v;
  });
}

function construire(L) {
  const t = (modele) => remplir(modele, L);
  /** Le README : un titre, la commande pour le lancer sur son ordinateur, et une invitation à modifier. */
  const lisezMoi = (titre, lancer) => `# ${titre}\n\n${L.invitation}\n${lancer ? `\n${L.lancer}${L.sep} \`${lancer}\`\n` : ''}`;
  const nom = (base) => `${L.prefixeNom}-${base}`;

  return {
    site: {
      nom: L.nomSite,
      fichiers: {
        'index.html': t(`<!doctype html>
<html lang="«lang»">
<head>
  <meta charset="utf-8">
  <title>«siteTitre»</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <h1>«bonjour»«excl»</h1>
  <p>«siteTexte»</p>
  <script src="script.js"></script>
</body>
</html>
`),
        'style.css': `body {
  font-family: system-ui, sans-serif;
  margin: 2rem;
}
`,
        'script.js': t(`console.log('«siteLog»');
`),
        'README.md': `# ${L.siteTitre}\n\n${L.invitation}\n`,
      },
    },

    javascript: {
      nom: nom('javascript'),
      fichiers: {
        'index.js': t(`// «petit JavaScript»
function «salut»(«nom») {
  return \`«bonjour» \${«nom»}«excl»\`;
}

const «noms» = ['Ada', 'Alan', 'Grace'];
for (const «nom» of «noms») {
  console.log(«salut»(«nom»));
}
`),
        'README.md': lisezMoi(L.exemple('JavaScript'), 'node index.js'),
      },
    },

    typescript: {
      nom: nom('typescript'),
      fichiers: {
        'index.ts': t(`// «tsNote»
interface «Personne» {
  «nom»: string;
  age: number;
}

function «presenter»(p: «Personne»): string {
  return \`\${p.«nom»} «a» \${p.age} «ans»\`;
}

const «gens»: «Personne»[] = [
  { «nom»: 'Ada', age: 36 },
  { «nom»: 'Alan', age: 41 },
];

for (const p of «gens») {
  console.log(«presenter»(p));
}
`),
        'README.md': lisezMoi(L.exemple('TypeScript'), 'npx tsx index.ts'),
      },
    },

    python: {
      nom: nom('python'),
      fichiers: {
        'main.py': t(`# «petit Python»
def «salut»(«nom»):
    return f"«bonjour» {«nom»}«excl»"


def main():
    for «nom» in ["Ada", "Alan", "Grace"]:
        print(«salut»(«nom»))


if __name__ == "__main__":
    main()
`),
        'README.md': lisezMoi(L.exemple('Python'), 'python3 main.py'),
      },
    },

    c: {
      nom: nom('c'),
      fichiers: {
        'main.c': t(`/* «petit C» */
#include <stdio.h>

int main(void) {
    const char *«noms»[] = {"Ada", "Alan", "Grace"};
    for (int i = 0; i < 3; i++) {
        printf("«bonjour» %s«excl»\\n", «noms»[i]);
    }
    return 0;
}
`),
        'README.md': lisezMoi(L.exemple('C'), 'gcc main.c -o hello && ./hello'),
      },
    },

    cpp: {
      nom: nom('cpp'),
      fichiers: {
        'main.cpp': t(`// «petit C++»
#include <iostream>
#include <string>
#include <vector>

int main() {
    const std::vector<std::string> «noms» = {"Ada", "Alan", "Grace"};
    for (const auto& «nom» : «noms») {
        std::cout << "«bonjour» " << «nom» << "«excl»" << std::endl;
    }
    return 0;
}
`),
        'README.md': lisezMoi(L.exemple('C++'), 'g++ main.cpp -o hello && ./hello'),
      },
    },

    java: {
      nom: nom('java'),
      fichiers: {
        'Main.java': t(`// «petit Java»
public class Main {
    static String «salut»(String «nom») {
        return "«bonjour» " + «nom» + "«excl»";
    }

    public static void main(String[] args) {
        String[] «noms» = {"Ada", "Alan", "Grace"};
        for (String «nom» : «noms») {
            System.out.println(«salut»(«nom»));
        }
    }
}
`),
        'README.md': lisezMoi(L.exemple('Java'), 'java Main.java'),
      },
    },

    csharp: {
      nom: nom('csharp'),
      fichiers: {
        'Program.cs': t(`// «petit C#»
using System;
using System.Collections.Generic;

class Program
{
    static string «Salut»(string «nom»)
    {
        return $"«bonjour» {«nom»}«excl»";
    }

    static void Main()
    {
        var «noms» = new List<string> { "Ada", "Alan", "Grace" };
        foreach (var «nom» in «noms»)
        {
            Console.WriteLine(«Salut»(«nom»));
        }
    }
}
`),
        'README.md': lisezMoi(L.exemple('C#'), `dotnet new console ${L.puis} dotnet run`),
      },
    },

    go: {
      nom: nom('go'),
      fichiers: {
        // « \u0069mport » : la ligne ne doit pas commencer par le mot « import » dans ce fichier (le constructeur du fichier unique la prendrait pour un import de module).
        'main.go': t(`// «petit Go»
package main

\u0069mport "fmt"

func «salut»(«nom» string) string {
	return fmt.Sprintf("«bonjour» %s«excl»", «nom»)
}

func main() {
	«noms» := []string{"Ada", "Alan", "Grace"}
	for _, «nom» := range «noms» {
		fmt.Println(«salut»(«nom»))
	}
}
`),
        'go.mod': t(`module «prefixeNom»\n\ngo 1.22\n`),
        'README.md': lisezMoi(L.exemple('Go'), 'go run .'),
      },
    },

    rust: {
      nom: nom('rust'),
      fichiers: {
        'Cargo.toml': t(`[package]\nname = "«prefixeNom»"\nversion = "0.1.0"\nedition = "2021"\n`),
        'src/main.rs': t(`// «petit Rust»
fn «salut»(«nom»: &str) -> String {
    format!("«bonjour» {}«excl»", «nom»)
}

fn main() {
    let «noms» = vec!["Ada", "Alan", "Grace"];
    for «nom» in &«noms» {
        println!("{}", «salut»(«nom»));
    }
}
`),
        'README.md': lisezMoi(L.exemple('Rust'), 'cargo run'),
      },
    },

    php: {
      nom: nom('php'),
      fichiers: {
        'index.php': t(`<?php
// «petitScript PHP»
function «salut»(string $«nom»): string {
    return "«bonjour» $«nom»«excl»";
}

$«noms» = ['Ada', 'Alan', 'Grace'];
foreach ($«noms» as $«nom») {
    echo «salut»($«nom») . "\\n";
}
`),
        'README.md': lisezMoi(L.exemple('PHP'), 'php index.php'),
      },
    },

    shell: {
      nom: nom('shell'),
      fichiers: {
        [`${L.salut}.sh`]: t(`#!/usr/bin/env bash
# «petitScript bash»
«salut»() {
  echo "«bonjour» $1«excl»"
}

«noms»=(Ada Alan Grace)
for «nom» in "\${«noms»[@]}"; do
  «salut» "$«nom»"
done
`),
        'README.md': lisezMoi(L.exemple('shell'), `bash ${L.salut}.sh`),
      },
    },
  };
}

/** Les exemples dans chaque langue de l'interface : EXEMPLES.fr.python.fichiers['main.py']… */
export const EXEMPLES = { fr: construire(MOTS.fr), en: construire(MOTS.en) };

/** Crée un projet d'exemple (dans un dossier libre) dans la langue demandée et retourne son nom. */
export async function creerExemple(disque, id, nomLibre, langue = 'fr') {
  const exemple = (EXEMPLES[langue] ?? EXEMPLES.fr)[id];
  const nom = nomLibre(disque, exemple.nom);
  for (const [fichier, texte] of Object.entries(exemple.fichiers)) await disque.ecrire(`/${nom}/${fichier}`, texte);
  return nom;
}
