# Third-party and original-material notices

The root MIT license covers original project code/documentation, subject to pre-existing notices retained in the historical research directories. It does not grant rights to firmware or software supplied by other owners.

| Material | Treatment |
|---|---|
| Original documentation, Logger and Viewer C# sources, and project launchers and research tools | Root MIT scope, with existing component notices retained |
| Existing Python prototype / XDF research | Original MIT notices preserved; historical dates/status preserved |
| Project-generated SW914 checksum DLL | Included with its original C source and project notice; not the EdiabasLib transport DLL |
| EdiabasLib / modified Api32.dll | GPLv3 upstream; binaries only in separate private archive, exact patch recipe public |
| BMW/Bosch ECU ROM/EPROM contents | The [two verified SW914 references](firmware/sw914/) are owner-supplied readouts. BMW/Bosch firmware is outside the root MIT license. |
| BMW PRG/IPO/GRP and diagnostic runtimes | Third-party; provide the matching files locally, including for the portable INPA launcher |
| Reference PDFs, schematics, web photos | Original authors' rights remain; original copies private where available |
| Owner's ECU photos and raw logs | Private raw evidence; the public tree contains aggregate XDF validation data and a simulated Viewer sample |

The exact historical upstream build commit of Api32.dll is unknown. A two-byte modification does not remove upstream license obligations. Before distributing modified upstream binaries beyond the original private working material, establish the applicable source/notices obligations. The public package intentionally supplies a reproducible, hash-guarded patch recipe rather than bundling that DLL.

Historical source files may refer to other software, SDK declarations or reference binaries absent from this package. Their names are not a claim that those dependencies are freely redistributable or included.
