{
  description = "Dhwani Bridge - Native Linux CLAP/VST3 MIDI-FX plugin for REAPER";

  inputs = {
    nixpkgs.url = "nixpkgs";
  };

  outputs = { self, nixpkgs }:
    let
      system = "x86_64-linux";
      pkgs = import nixpkgs { inherit system; };
      runtimeLibs = with pkgs; [
        libGL
        libglvnd
        libx11
        libxcursor
        libxrandr
        libxi
        libxcb
        libxkbcommon
        wayland
        stdenv.cc.cc.lib
      ];
    in {
      devShells.${system}.default = pkgs.mkShell {
        nativeBuildInputs = with pkgs; [
          pkg-config
          patchelf
        ];
        buildInputs = [
          pkgs.cargo
          pkgs.rustc
        ] ++ runtimeLibs;
        LD_LIBRARY_PATH = pkgs.lib.makeLibraryPath runtimeLibs;
        DHWANI_RPATH = pkgs.lib.makeLibraryPath runtimeLibs;
      };
    };
}
