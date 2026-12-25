{
  description = "NexusTavern";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.11";

  outputs = { self, nixpkgs, ... }:
    let
      system = "x86_64-linux";
      pkgs = nixpkgs.legacyPackages.${system};
      nodejs = pkgs.nodejs_24;
      manifest = builtins.fromJSON (builtins.readFile ./package.json);
      dev = pkgs.writeShellApplication {
        name = "nexus-tavern-dev";
        runtimeInputs = [ nodejs ];
        text = ''
          if [[ ! -f flake.nix || ! -f server/index.js || ! -f package-lock.json ]]; then
            echo 'Run nix run from the NexusTavern project root.' >&2
            exit 1
          fi

          export NEXUSTAVERN_HOST=127.0.0.1
          export NEXUSTAVERN_AUTO_RECLAIM_PORT=0
          npm install --include=dev --prefer-offline --no-save --no-audit --no-fund
          exec npm run dev
        '';
      };
    in
    {
      apps.${system} = {
        default = {
          type = "app";
          program = pkgs.lib.getExe dev;
        };
        production = {
          type = "app";
          program = pkgs.lib.getExe self.packages.${system}.default;
        };
      };

      devShells.${system}.default = pkgs.mkShellNoCC {
        packages = [ nodejs ];
      };

      packages.${system}.default = pkgs.buildNpmPackage {
        pname = manifest.name;
        inherit (manifest) version;
        inherit nodejs;

        src = pkgs.lib.fileset.toSource {
          root = ./.;
          fileset = pkgs.lib.fileset.unions [
            ./.npmrc
            ./package.json
            ./package-lock.json
            ./index.html
            ./vite.config.js
            ./public
            ./server
            ./src
          ];
        };

        npmDeps = pkgs.importNpmLock { npmRoot = ./.; };
        npmConfigHook = pkgs.importNpmLock.npmConfigHook;
        nativeBuildInputs = [ pkgs.makeWrapper ];

        # Keep data in the launch directory, outside the read-only store.
        postPatch = ''
          substituteInPlace server/utils/paths.js \
            --replace-fail "path.join(ROOT_DIR, 'data')" "path.resolve('data')"
        '';

        installPhase = ''
          runHook preInstall
          npm prune --omit=dev --offline --ignore-scripts --no-audit
          app="$out/lib/nexus-tavern"
          mkdir -p "$app" "$out/bin"
          cp -r dist server src node_modules package.json "$app/"
          makeWrapper ${nodejs}/bin/node "$out/bin/nexus-tavern" \
            --add-flags "$app/server/index.js" \
            --set-default NEXUSTAVERN_HOST 127.0.0.1
          runHook postInstall
        '';

        meta.mainProgram = "nexus-tavern";
      };
    };
}
